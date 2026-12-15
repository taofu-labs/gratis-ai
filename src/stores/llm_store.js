import { create } from 'zustand'
import { log } from 'mentie'
import { create_provider } from '../providers/factory'
import GratisProvider, { is_cloud_model } from '../providers/gratis_provider'
import { clear_session, pro_available } from '../utils/gratis_auth'
import { storage_key } from '../utils/branding'
import { has_visible_output } from '../utils/llama_server_protocol'
import { get_model_by_id, implied_bandwidth_gbs } from '../utils/model_catalog'
import { record_bandwidth_sample, record_speed_ratio } from '../utils/speed_calibration'

// Provider status strings → i18n stage keys (pages namespace). Unknown
// statuses keep the previous stage so the UI never shows raw English.
const LOAD_STAGE_PATTERNS = [
    [ /verifying/i, `load_stage_verifying` ],
    [ /checking/i, `load_stage_checking_memory` ],
    [ /measuring gpu/i, `load_stage_measuring_gpu` ],
    [ /retrying safely on cpu/i, `load_stage_cpu_retry` ],
    [ /gpu acceleration/i, `load_stage_loading_gpu` ],
    [ /cpu fallback|into memory|^loading model/i, `load_stage_loading_memory` ],
    [ /ready/i, `load_stage_ready` ],
]

const stage_from_status = ( status = `` ) => LOAD_STAGE_PATTERNS.find( ( [ pattern ] ) => pattern.test( status ) )?.[ 1 ]

const HIDDEN_TAB_FLUSH_MS = 250

// Typing pause before the draft is read ahead; newer text replaces older
const WARM_DEBOUNCE_MS = 400
let warm_timer = null

const cancel_warm = () => {
    clearTimeout( warm_timer )
    warm_timer = null
}

// Before a provider reports, assume a text-only model with a small context
const DEFAULT_CAPABILITIES = Object.freeze( { image_input: false, image_blocked: null, context_size: 4096 } )

/**
 * Provider capabilities, tolerating providers that report less. Image input
 * is gated on `has_image_input()`, which both runtimes implement.
 */
const read_capabilities = provider => {
    const reported = provider?.get_capabilities?.() || {}
    return {
        ...DEFAULT_CAPABILITIES,
        ...reported,
        context_size: reported.context_size || DEFAULT_CAPABILITIES.context_size,
        image_input: !!provider?.has_image_input?.(),
    }
}

/**
 * Coalesce streamed text updates to one per animation frame. Re-rendering and
 * markdown parsing then scale with frames instead of tokens, which leaves the
 * CPU to the inference worker on low-core devices.
 * @param {Function} fn - Receiver of the latest arguments
 * @returns {Function} Throttled caller with a synchronous `flush()`
 */
const per_frame = fn => {

    let pending = null
    let cancel = null
    let scheduled_hidden = false
    const is_hidden = () => typeof document !== `undefined` && document.hidden

    const flush = () => {
        cancel?.()
        cancel = null
        if( !pending ) return
        const args = pending
        pending = null
        fn( ...args )
    }

    // Hidden tabs get no animation frames; a timer keeps partial saves flowing
    const schedule = () => {
        scheduled_hidden = is_hidden()
        if( scheduled_hidden ) {
            const timer = setTimeout( flush, HIDDEN_TAB_FLUSH_MS )
            return () => clearTimeout( timer )
        }
        const frame = requestAnimationFrame( flush )
        return () => cancelAnimationFrame( frame )
    }

    const call = ( ...args ) => {
        pending = args

        // A frame queued just before the tab hid would never fire
        if( cancel && scheduled_hidden !== is_hidden() ) {
            cancel()
            cancel = null
        }
        cancel ||= schedule()
    }

    call.flush = flush
    return call

}

/**
 * Shared LLM state store — singleton across all pages.
 *
 * Both HomePage (preload) and ChatPage (inference) share the same
 * provider instance and loading state, preventing duplicate model loads
 * when navigating between pages.
 */
const use_llm_store = create( ( set, get ) => ( {

    // ── State ────────────────────────────────────────────────────────

    is_loading: false,
    is_generating: false,
    loaded_model_id: null,
    load_stage: null,
    load_started_at: null,
    stats: null,
    error: null,

    // { total, cache, processed, time_ms } while llama.cpp reads the prompt
    prompt_progress: null,

    // What the loaded model reads: { image_input, image_blocked, context_size }
    capabilities: DEFAULT_CAPABILITIES,

    // ── Internal (not consumed by UI) ────────────────────────────────

    _provider: null,
    _provider_type: null,
    _provider_promise: null,
    _load_promise: null,
    _loading_model_id: null,
    _stop_requested: false,
    _run: null,

    // ── Actions ──────────────────────────────────────────────────────

    /**
     * Ensure the provider is initialised (handles async creation).
     * Uses a shared promise so all concurrent callers get the same instance.
     *
     * `cloud:` ids get the Gratis Pro provider; switching type unloads the old
     * one, so a local model's RAM is freed while a cloud model is in use.
     * Stale cloud-provider model IDs from earlier builds are cleared so users
     * land back on the local model picker.
     */
    ensure_provider: async ( model_id ) => {

        const state = get()
        const target_id = model_id || localStorage.getItem( storage_key( `active_model_id` ) ) || ``
        const target_type = is_cloud_model( target_id ) ? `cloud` : `local`

        const current_type = state._provider_type

        // Gracefully handle stale cloud prefixes from previous versions, and
        // Pro models saved while Pro was on (it is off in this build)
        if( target_id.startsWith( `runpod:` )
            || target_id.startsWith( `openrouter:` )
            || target_id.startsWith( `venice:` )
            || is_cloud_model( target_id ) && !pro_available() ) {
            log.warn( `[use_llm] Stale unsupported model prefix — clearing active model` )
            localStorage.removeItem( storage_key( `active_model_id` ) )
            if( is_cloud_model( target_id ) ) clear_session()
            throw new Error( `This model connection is no longer supported. Choose a local model to continue.` )
        }

        // A provider of this type exists or is being created: share it
        const existing = state._provider || state._provider_promise
        if( existing && current_type === target_type ) return existing

        // Switch type. Detach the old provider synchronously so no caller can
        // reuse it mid-disposal; the new one is created once it has let go
        if( existing ) log.info( `[use_llm] Switching provider type: ${ current_type } → ${ target_type }` )
        const disposed = Promise.resolve( existing ).then( old => old?.unload_model() ).catch( () => {} )

        const promise = disposed.then( () => target_type === `cloud` ? new GratisProvider() : create_provider() )
        set( { _provider: null, _provider_type: target_type, _provider_promise: promise, loaded_model_id: null } )

        const provider = await promise

        // A later switch superseded this one: its provider owns the store
        if( get()._provider_promise === promise ) set( { _provider: provider } )
        return provider

    },

    /**
     * Load a model by ID, with deduplication.
     * If a load for the same model is already in-flight, returns
     * the existing promise instead of starting a new one.
     *
     * @param {string} model_id
     * @param {Function} [on_progress]
     * @returns {Promise<void>}
     */
    load_model: async ( model_id, on_progress ) => {

        const state = get()

        // Already loaded — nothing to do
        if( state.loaded_model_id === model_id
            && !state.is_loading
            && state._provider?.is_ready() ) return

        // Already loading this exact model — return existing promise
        if( state._load_promise && state._loading_model_id === model_id ) {
            return state._load_promise
        }

        // A warm-up queued for the old model must not reach the new one
        cancel_warm()

        // `promise` is read in the IIFE's finally, which always runs after its
        // first await, by which time the const below is initialised
        const promise = ( async () => {

            // Mirror provider stages into the store so every page can show them
            const track_progress = progress => {
                const load_stage = stage_from_status( progress?.status )
                if( load_stage && get()._loading_model_id === model_id ) set( { load_stage } )
                on_progress?.( progress )
            }

            // Provider creation can reject too (a retired model id): inside the try,
            // so the finally below still clears the loading state
            let provider
            try {
                provider = await get().ensure_provider( model_id )
                log.info( `[use_llm] Loading model: ${ model_id }` )
                await provider.load_model( model_id, track_progress )

                // Stopped mid-load (an unload emptied the slot): the provider may still have
                // finished, so free it rather than publish a model nobody asked for any more
                if( get()._load_promise !== promise ) {
                    if( !get()._load_promise || get()._provider !== provider ) await provider.unload_model().catch( () => {} )
                    log.info( `[use_llm] Load of ${ model_id } finished after it was stopped` )
                    return
                }

                // Use provider's canonical ID — reflects a potentially recreated endpoint
                const final_model_id = provider.get_loaded_model() || model_id
                set( { loaded_model_id: final_model_id, capabilities: read_capabilities( provider ) } )
                log.info( `[use_llm] Model loaded successfully: ${ final_model_id }` )
            } catch ( err ) {

                // A newer load or an unload superseded this one and owns the outcome
                // (an unload clears the slot synchronously, so a stopped load lands here too)
                if( err.name === `LoadInterruptedError` || get()._load_promise !== promise ) {
                    log.info( `[use_llm] Load of ${ model_id } superseded` )
                    return
                }

                log.error( `[use_llm] Model load failed:`, err.message )
                set( { error: err.message } )
                throw err
            } finally {
                // Only the load that still owns the slot may clear it; a
                // superseded load must not wipe its replacement's state
                if( get()._load_promise === promise ) {
                    set( { is_loading: false, load_stage: null, _load_promise: null, _loading_model_id: null } )
                }
            }

        } )()

        // Set ALL loading state in one synchronous call — prevents a race
        // where a concurrent caller sees _load_promise but _loading_model_id
        // hasn't been set yet (it was previously inside the async IIFE,
        // after the first `await`, giving a window for the dedup to miss)
        set( {
            is_loading: true,
            error: null,
            load_stage: `load_stage_starting`,
            load_started_at: Date.now(),
            _loading_model_id: model_id,
            _load_promise: promise,
        } )

        return promise

    },

    /**
     * Stream a chat completion.
     * Manages is_generating and prompt_progress, and accumulates stats.
     * A user stop resolves with the partial text and `stats.stopped`.
     *
     * @param {Array} messages
     * @param {Object} [opts]
     * @param {Function} on_token - Called with ( full_text, latest_chunk ), at most once per frame
     * @returns {Promise<{ text: string, stats: Object }>}
     */
    chat_stream: async ( messages, opts, on_token ) => {

        cancel_warm()
        const provider = get()._provider

        if( !provider || !provider.is_ready() ) {
            throw new Error( `No model loaded` )
        }

        // Identifies this run, so a stopped predecessor settling late cannot
        // clear the state of the reply that replaced it
        const run = {}
        set( { is_generating: true, prompt_progress: null, stats: null, error: null, _stop_requested: false, _run: run } )

        let full_text = ``
        let chunk_count = 0
        let timings = null
        const emit = per_frame( ( ...args ) => on_token?.( ...args ) )
        const show_progress = per_frame( prompt_progress => set( { prompt_progress } ) )
        let first_token_time = null
        const start_time = performance.now()

        // Prefer llama.cpp's own counts; chunk counting is the Electron fallback
        const build_stats = extra => {
            const elapsed_ms = performance.now() - start_time
            const ttft_ms = first_token_time ? first_token_time - start_time : 0
            const decode_ms = first_token_time ? elapsed_ms - ttft_ms : 0
            return {
                tokens_generated: timings?.predicted_n ?? chunk_count,
                tokens_per_second: timings?.predicted_per_second
                    ?? ( decode_ms > 0 ? chunk_count / ( decode_ms / 1000 ) : 0 ),
                elapsed_ms,
                ttft_ms,
                decode_ms,
                ... timings?.prompt_n ? { prompt_tokens: timings.prompt_n } : {},
                // Speed tips must judge the model that is loaded now, not an earlier one
                model_id: get().loaded_model_id,
                ...extra,
            }
        }

        try {

            const stream = provider.chat_stream( messages, opts )

            for await ( const chunk of stream ) {

                // Metadata from wllama: prompt reading progress and final timings
                if( typeof chunk !== `string` ) {
                    if( chunk.prompt_progress && get()._run === run ) show_progress( chunk.prompt_progress )
                    if( chunk.timings ) ( { timings } = chunk )
                    continue
                }

                full_text += chunk
                chunk_count++

                // A template's prefilled think tags arrive before the prompt is read: not a first token
                if( !first_token_time && has_visible_output( full_text ) ) {
                    first_token_time = performance.now()
                    show_progress.flush()
                    set( { prompt_progress: null } )
                }
                emit( full_text, chunk )
            }
            emit.flush()

            const stopped = get()._stop_requested
            const generation_stats = build_stats( stopped ? { stopped } : {} )

            log.info( `[use_llm] Generation ${ stopped ? `stopped` : `complete` }: ${ generation_stats.tokens_generated } tokens in ${ generation_stats.elapsed_ms.toFixed( 0 ) }ms (TTFT ${ generation_stats.ttft_ms.toFixed( 0 ) }ms)` )

            // An empty reply that nobody stopped usually means a template problem
            if( !stopped && !full_text ) {
                full_text = `*The model returned an empty response. This can happen when the chat template is incompatible. Try a different model or check the browser console for details.*`
                if( on_token ) on_token( full_text )
            }

            // Every real reply teaches the picker this device's actual speed
            const model = get_model_by_id( get().loaded_model_id )
            const runtime = globalThis.window?.electronAPI?.native_inference ? `electron` : `browser`
            const { tokens_per_second, tokens_generated } = generation_stats
            const mobile_app = [ `android`, `ios` ].includes( globalThis.window?.electronAPI?.platform )
            if( model ) record_bandwidth_sample( runtime, implied_bandwidth_gbs( model, runtime, tokens_per_second, mobile_app ), tokens_generated )
            if( model?.browser_tps && runtime === `browser` ) record_speed_ratio( tokens_per_second / model.browser_tps, { tokens: tokens_generated } )

            set( { stats: generation_stats } )
            return { text: full_text, stats: generation_stats }

        } catch ( err ) {

            emit.flush()

            // User-initiated stop — keep the partial text and mark it
            if( err.name === `AbortError` || get()._stop_requested ) {
                const generation_stats = build_stats( { stopped: true } )
                log.info( `[use_llm] Generation stopped after ${ generation_stats.tokens_generated } tokens` )
                set( { stats: generation_stats } )
                return { text: full_text, stats: generation_stats }
            }

            // Real error — log, set state, and re-throw so callers can display it
            log.error( `[use_llm] Generation error:`, err.message )
            set( {
                error: err.message,
                ... provider.is_ready() ? {} : { loaded_model_id: null },
            } )
            throw err

        } finally {
            show_progress.flush()
            if( get()._run === run ) set( { is_generating: false, prompt_progress: null, _stop_requested: false, _run: null } )
        }

    },

    /**
     * Read the next prompt ahead of time while the user reads or types, so
     * sending only costs the tokens that changed. Debounced; the newest
     * messages win. A no-op for providers without prefill (native apps) and
     * while a model loads or a reply streams.
     *
     * @param {Array} messages - Exactly what the next chat_stream will send, minus unsent text
     */
    warm: ( messages ) => {

        cancel_warm()

        warm_timer = setTimeout( () => {
            warm_timer = null
            const { _provider: provider, is_loading, is_generating } = get()
            if( is_loading || is_generating || !provider?.prefill || !provider.is_ready() ) return
            provider.prefill( messages )
        }, WARM_DEBOUNCE_MS )

    },

    /** Drop a queued warm-up whose prompt no longer applies. */
    cancel_warm,

    /**
     * Abort current generation. The UI updates at once; the provider
     * finishes its in-flight work in the background.
     */
    abort: () => {
        const { _provider: provider, is_generating } = get()
        if( is_generating ) set( { _stop_requested: true } )
        if( provider ) provider.abort()
    },

    /**
     * Unload the current model.
     * Clears all loading state first — if a load is in-flight, exit()
     * kills the WASM worker and the pending loadModel() promise may
     * never settle, so we can't rely on the finally block to reset state.
     */
    unload_model: async () => {

        cancel_warm()
        const provider = get()._provider

        // Reset state synchronously so the next load_model call starts fresh
        // instead of deduplicating against a zombie promise
        set( {
            is_loading: false,
            loaded_model_id: null,
            capabilities: DEFAULT_CAPABILITIES,
            error: null,
            _load_promise: null,
            _loading_model_id: null,
        } )

        if( provider ) {
            await provider.unload_model()
        }

    },

    /**
     * Check if the provider is ready for inference
     * @returns {boolean}
     */
    is_ready: () => {
        return get()._provider?.is_ready() || false
    },

} ) )

export default use_llm_store
