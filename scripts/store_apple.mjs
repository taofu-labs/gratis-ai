// Fill the App Store listing through the App Store Connect API: localized text,
// categories, age rating, review contact, price, availability, build and screenshots.
// Idempotent: re-running updates in place and replaces screenshots.
//
// Usage: node scripts/store_apple.mjs <screenshots-dir> [--no-screenshots] [--platform=IOS|MAC_OS] [--submit]
// --submit sends the version to App Review afterwards (resolving a previous rejection first).
// App-level settings (categories, name, age rating, price, availability) are shared and
// written by the IOS run; MAC_OS only fills its own version (text, build, screenshots).
// Reads: store/copy.json, store/apple.json; screenshots from scripts/store_compose.mjs

import { createHash } from 'crypto'
import { readFileSync, readdirSync, statSync } from 'fs'
import { api, env, token } from './app_store_connect.js'

const USAGE = `Usage: node scripts/store_apple.mjs <screenshots-dir> [--no-screenshots] [--platform=IOS|MAC_OS] [--submit]`

// Strict flags: `--platform MAC_OS` (a space) must not quietly edit and submit iOS
const flags = process.argv.slice( 2 ).filter( arg => arg.startsWith( `--` ) )
const unknown = flags.filter( flag => ![ `--no-screenshots`, `--submit` ].includes( flag ) && !/^--platform=[A-Z_]+$/.test( flag ) )
if( unknown.length || flags.filter( flag => flag.startsWith( `--platform=` ) ).length > 1 ) throw new Error( `Unexpected flag ${ unknown.join( ` ` ) }\n${ USAGE }` )
const positional = process.argv.slice( 2 ).filter( arg => !arg.startsWith( `--` ) )
if( positional.length > 1 ) throw new Error( `Unexpected argument ${ positional.slice( 1 ).join( ` ` ) }\n${ USAGE }` )

const [ SHOTS ] = positional
const SKIP_SHOTS = process.argv.includes( `--no-screenshots` )
const SUBMIT = process.argv.includes( `--submit` )
const COPY = JSON.parse( readFileSync( `store/copy.json`, `utf8` ) )
const SETTINGS = JSON.parse( readFileSync( `store/apple.json`, `utf8` ) )
const APP = env.ASC_APP_ID
const PLATFORM = process.argv.find( arg => arg.startsWith( `--platform=` ) )?.split( `=` )[ 1 ] || `IOS`
const TARGET = SETTINGS.platforms[ PLATFORM ]
const log = ( ...parts ) => console.log( `•`, ...parts )

// Fail before any write: a typo here would otherwise edit the wrong platform
if( !TARGET ) throw new Error( `Unknown --platform=${ PLATFORM } (store/apple.json has ${ Object.keys( SETTINGS.platforms ).join( `, ` ) })` )
if( !SKIP_SHOTS && !SHOTS ) throw new Error( USAGE )
if( SUBMIT && !TARGET.build ) throw new Error( `--submit needs a build number in store/apple.json` )

// ─── Version: number, copyright, build, review contact ────────────────────────

const versions = await api( `/apps/${ APP }/appStoreVersions?filter[platform]=${ PLATFORM }&limit=50` )
const state_of = item => item.attributes.appStoreState
const EDITABLE = [ `PREPARE_FOR_SUBMISSION`, `DEVELOPER_REJECTED`, `REJECTED`, `METADATA_REJECTED`, `INVALID_BINARY` ]
const IN_FLIGHT = [ `WAITING_FOR_REVIEW`, `IN_REVIEW`, `PENDING_DEVELOPER_RELEASE`, `PENDING_APPLE_RELEASE`,
    `PROCESSING_FOR_APP_STORE`, `WAITING_FOR_EXPORT_COMPLIANCE`, `ACCEPTED` ]

// This version number already past editing (a re-run, or already released): nothing to change
const done = versions.find( item => item.attributes.versionString === TARGET.version && !EDITABLE.includes( state_of( item ) ) )
if( done ) {
    log( PLATFORM, TARGET.version, `is already ${ state_of( done ) }, nothing to do` )
    process.exit( 0 )
}

// Reuse the editable version (this number first); when none is open, start the next one,
// unless another version still waits for review or release (Apple refuses a new version then)
const editable = versions.find( item => item.attributes.versionString === TARGET.version && EDITABLE.includes( state_of( item ) ) )
    || versions.find( item => EDITABLE.includes( state_of( item ) ) )
if( editable && editable.attributes.versionString !== TARGET.version ) log( `renaming editable version`, editable.attributes.versionString, `→`, TARGET.version )
const blocker = versions.find( item => IN_FLIGHT.includes( state_of( item ) ) )
if( !editable && blocker ) throw new Error( `${ PLATFORM } ${ blocker.attributes.versionString } is ${ state_of( blocker ) }: release or developer-reject it before ${ TARGET.version } can be created` )

// Mac builds come from the Release Mac App Store workflow; until one is VALID the version just waits
const [ build ] = TARGET.build ? await api( `/builds?filter[app]=${ APP }&filter[version]=${ TARGET.build }&filter[processingState]=VALID&filter[preReleaseVersion.platform]=${ PLATFORM }` ) : []
if( TARGET.build && !build ) throw new Error( `Build ${ TARGET.build } is not VALID yet` )

const version = editable || await api( `/appStoreVersions`, { method: `POST`, body: { type: `appStoreVersions`,
    attributes: { platform: PLATFORM, versionString: TARGET.version },
    relationships: { app: { data: { type: `apps`, id: APP } } } } } )

await api( `/appStoreVersions/${ version.id }`, { method: `PATCH`, body: { type: `appStoreVersions`, id: version.id,
    attributes: { versionString: TARGET.version, copyright: SETTINGS.copyright, releaseType: `MANUAL` },
    ...( build && { relationships: { build: { data: { type: `builds`, id: build.id } } } } ),
} } )
log( PLATFORM, `version`, TARGET.version, `build`, build ? TARGET.build : `none yet` )


// App-level info locks while a version waits for review or release; read it after the
// version step, since opening a new version also opens a fresh, editable app info
const EDITABLE_INFO = [ `PREPARE_FOR_SUBMISSION`, `DEVELOPER_REJECTED`, `REJECTED` ]
const info = ( await api( `/apps/${ APP }/appInfos` ) ).find( item => EDITABLE_INFO.includes( item.attributes.state ) )
if( PLATFORM === `IOS` && !info ) console.warn( `⚠ App info is locked (a version awaits release): categories, name, privacy URL and age rating left as they are` )

if( PLATFORM === `IOS` && info ) {

    // ─── App-level: content rights, categories, name / subtitle / privacy URL ──────

    await api( `/apps/${ APP }`, { method: `PATCH`, body: { type: `apps`, id: APP, attributes: { contentRightsDeclaration: SETTINGS.content_rights } } } )

    await api( `/appInfos/${ info.id }`, { method: `PATCH`, body: { type: `appInfos`, id: info.id, relationships: {
        primaryCategory: { data: { type: `appCategories`, id: SETTINGS.primary_category } },
        secondaryCategory: { data: { type: `appCategories`, id: SETTINGS.secondary_category } },
    } } } )
    log( `categories`, SETTINGS.primary_category, SETTINGS.secondary_category )

    for( const [ , { apple_locale: locale, apple } ] of Object.entries( COPY ) ) {
        const attributes = { name: apple.name, subtitle: apple.subtitle, privacyPolicyUrl: SETTINGS.privacy_url }
        const existing = ( await api( `/appInfos/${ info.id }/appInfoLocalizations?limit=50` ) ).find( item => item.attributes.locale === locale )
        if( existing ) await api( `/appInfoLocalizations/${ existing.id }`, { method: `PATCH`, body: { type: `appInfoLocalizations`, id: existing.id, attributes } } )
        else await api( `/appInfoLocalizations`, { method: `POST`, body: { type: `appInfoLocalizations`, attributes: { ...attributes, locale },
            relationships: { appInfo: { data: { type: `appInfos`, id: info.id } } } } } )
        log( `app info`, locale )
    }


    // ─── Age rating ───────────────────────────────────────────────────────────────

    const age = await api( `/appInfos/${ info.id }/ageRatingDeclaration` )
    await api( `/ageRatingDeclarations/${ age.id }`, { method: `PATCH`, body: { type: `ageRatingDeclarations`, id: age.id, attributes: SETTINGS.age_rating } } )
    log( `age rating declaration` )

}


const review = await api( `/appStoreVersions/${ version.id }/appStoreReviewDetail` ).catch( () => null )
// A platform may replace the shared recording link / notes (`review_video`, `notes`: the Mac's
// differ from the iPhone's); its `review_notes` (e.g. the Mac's entitlement rationale) follow them.
// App Review asks for a physical-device screen recording first; `review_video` holds its link
const review_video = TARGET.review_video ?? SETTINGS.review_video
const video = review_video && `1. Screen recording: ${ review_video }`
if( !video ) console.warn( `⚠ store/apple.json review_video is empty, App Review will ask for the screen recording again` )
const notes = [ video, TARGET.notes ?? SETTINGS.review.notes, TARGET.review_notes ].filter( Boolean ).join( `\n\n` )
const review_attributes = { ...SETTINGS.review, notes, demoAccountRequired: false }
if( review ) await api( `/appStoreReviewDetails/${ review.id }`, { method: `PATCH`, body: { type: `appStoreReviewDetails`, id: review.id, attributes: review_attributes } } )
else await api( `/appStoreReviewDetails`, { method: `POST`, body: { type: `appStoreReviewDetails`, attributes: review_attributes,
    relationships: { appStoreVersion: { data: { type: `appStoreVersions`, id: version.id } } } } } )
log( `review contact` )


// ─── Localized version text ───────────────────────────────────────────────────

const version_localizations = {}
for( const [ , { apple_locale: locale, apple } ] of Object.entries( COPY ) ) {
    const attributes = { description: apple.description, keywords: apple.keywords, promotionalText: apple.promotional_text,
        supportUrl: SETTINGS.support_url, marketingUrl: SETTINGS.marketing_url }
    const list = await api( `/appStoreVersions/${ version.id }/appStoreVersionLocalizations?limit=50` )
    const existing = list.find( item => item.attributes.locale === locale )
    version_localizations[ locale ] = existing
        ? await api( `/appStoreVersionLocalizations/${ existing.id }`, { method: `PATCH`, body: { type: `appStoreVersionLocalizations`, id: existing.id, attributes } } )
        : await api( `/appStoreVersionLocalizations`, { method: `POST`, body: { type: `appStoreVersionLocalizations`, attributes: { ...attributes, locale },
            relationships: { appStoreVersion: { data: { type: `appStoreVersions`, id: version.id } } } } } )
    log( `description`, locale )
}


if( PLATFORM === `IOS` ) {

    // ─── Price (free) and availability (everywhere but excluded territories) ──────

    const [ free ] = ( await api( `/apps/${ APP }/appPricePoints?filter[territory]=USA&limit=1` ) ).filter( point => point.attributes.customerPrice === `0.0` )

    // The price schedule needs an "included" appPrices entry; send the raw JSON:API document
    const raw = async ( path, document ) => {
        const response = await fetch( `https://api.appstoreconnect.apple.com${ path.startsWith( `/v2/` ) ? `` : `/v1` }${ path }`, {
            method: `POST`, headers: { authorization: `Bearer ${ token() }`, 'content-type': `application/json` }, body: JSON.stringify( document ) } )
        if( !response.ok && response.status !== 409 ) throw new Error( `POST ${ path }: ${ response.status } ${ await response.text() }` )
        return response.status
    }

    log( `price`, await raw( `/appPriceSchedules`, {
        data: { type: `appPriceSchedules`, relationships: {
            app: { data: { type: `apps`, id: APP } },
            baseTerritory: { data: { type: `territories`, id: `USA` } },
            manualPrices: { data: [ { type: `appPrices`, id: `${ '${' }free}` } ] },
        } },
        included: [ { type: `appPrices`, id: `${ '${' }free}`, attributes: { startDate: null },
            relationships: { appPricePoint: { data: { type: `appPricePoints`, id: free.id } } } } ],
    } ) )

    const territories = await api( `/territories?limit=200` )
    const availability = territories.map( ( { id } ) => ( { type: `territoryAvailabilities`, id: `${ '${' }${ id }}`,
        attributes: { available: !SETTINGS.excluded_territories.includes( id ), releaseDate: null, preOrderEnabled: false },
        relationships: { territory: { data: { type: `territories`, id } } } } ) )
    log( `availability`, await raw( `/v2/appAvailabilities`, {
        data: { type: `appAvailabilities`, attributes: { availableInNewTerritories: true }, relationships: {
            app: { data: { type: `apps`, id: APP } },
            territoryAvailabilities: { data: availability.map( ( { type, id } ) => ( { type, id } ) ) },
        } },
        included: availability,
    } ), `excluded:`, SETTINGS.excluded_territories.join( `,` ) )

}


// ─── Screenshots ──────────────────────────────────────────────────────────────

const upload_screenshot = async ( set_id, path ) => {

    const bytes = readFileSync( path )
    const name = path.split( `/` ).slice( -3 ).join( `-` )
    const shot = await api( `/appScreenshots`, { method: `POST`, body: { type: `appScreenshots`,
        attributes: { fileName: name, fileSize: statSync( path ).size },
        relationships: { appScreenshotSet: { data: { type: `appScreenshotSets`, id: set_id } } } } } )

    // Apple hands out byte ranges; PUT each one where it says
    for( const { method, url, offset, length, requestHeaders } of shot.attributes.uploadOperations ) {
        const headers = Object.fromEntries( requestHeaders.map( ( { name, value } ) => [ name, value ] ) )
        const response = await fetch( url, { method, headers, body: bytes.subarray( offset, offset + length ) } )
        if( !response.ok ) throw new Error( `upload ${ name }: ${ response.status }` )
    }

    await api( `/appScreenshots/${ shot.id }`, { method: `PATCH`, body: { type: `appScreenshots`, id: shot.id,
        attributes: { uploaded: true, sourceFileChecksum: createHash( `md5` ).update( bytes ).digest( `hex` ) } } } )
}

if( !SKIP_SHOTS ) for( const [ lang, { apple_locale: locale } ] of Object.entries( COPY ) ) {

    const localization = version_localizations[ locale ]
    for( const [ device, display_type ] of Object.entries( TARGET.screenshot_types ) ) {

        const dir = `${ SHOTS }/${ device }/${ lang }`
        const files = readdirSync( dir ).filter( file => file.endsWith( `.png` ) ).sort()
        const sets = await api( `/appStoreVersionLocalizations/${ localization.id }/appScreenshotSets` )
        const set = sets.find( item => item.attributes.screenshotDisplayType === display_type )
            || await api( `/appScreenshotSets`, { method: `POST`, body: { type: `appScreenshotSets`, attributes: { screenshotDisplayType: display_type },
                relationships: { appStoreVersionLocalization: { data: { type: `appStoreVersionLocalizations`, id: localization.id } } } } } )

        // Replace whatever was there
        for( const old of await api( `/appScreenshotSets/${ set.id }/appScreenshots` ) ) await api( `/appScreenshots/${ old.id }`, { method: `DELETE` } )
        for( const file of files ) await upload_screenshot( set.id, `${ dir }/${ file }` )
        log( `screenshots`, locale, display_type, files.length )
    }
}



// ─── Submit for review ────────────────────────────────────────────────────────

if( SUBMIT ) {

    // A rejected submission blocks a new one until its items are resolved; it is then reused
    const active = ( await api( `/apps/${ APP }/reviewSubmissions?filter[platform]=${ PLATFORM }&filter[state]=READY_FOR_REVIEW,UNRESOLVED_ISSUES,WAITING_FOR_REVIEW,IN_REVIEW&limit=50` ) )
        .filter( item => item.attributes.platform === PLATFORM )
    const busy = active.find( item => [ `WAITING_FOR_REVIEW`, `IN_REVIEW` ].includes( item.attributes.state ) )
    if( busy ) throw new Error( `Review submission ${ busy.id } is already ${ busy.attributes.state }: wait for it or cancel it in App Store Connect` )
    if( active.length > 1 ) throw new Error( `${ active.length } open review submissions for ${ PLATFORM }: leave one in App Store Connect` )
    const [ open ] = active

    const submission = open || await api( `/reviewSubmissions`, { method: `POST`, body: { type: `reviewSubmissions`,
        attributes: { platform: PLATFORM }, relationships: { app: { data: { type: `apps`, id: APP } } } } } )

    // Touch only this version's items; anything else in the submission needs a human look
    const items = ( await api( `/reviewSubmissions/${ submission.id }/items?include=appStoreVersion&limit=50` ) )
        .filter( item => item.attributes.state !== `REMOVED` )
    const is_ours = item => item.relationships?.appStoreVersion?.data?.id === version.id
    const others = items.filter( item => !is_ours( item ) )
    if( others.length ) throw new Error( `Review submission ${ submission.id } also holds ${ others.length } other item(s): resolve or remove them in App Store Connect first` )

    for( const item of items.filter( item => item.attributes.state === `REJECTED` ) ) {
        await api( `/reviewSubmissionItems/${ item.id }`, { method: `PATCH`, body: { type: `reviewSubmissionItems`, id: item.id, attributes: { resolved: true } } } )
        log( `resolved rejected item`, item.id )
    }

    const has_version = items.some( is_ours )
    if( !has_version ) await api( `/reviewSubmissionItems`, { method: `POST`, body: { type: `reviewSubmissionItems`, relationships: {
        reviewSubmission: { data: { type: `reviewSubmissions`, id: submission.id } },
        appStoreVersion: { data: { type: `appStoreVersions`, id: version.id } },
    } } } )

    await api( `/reviewSubmissions/${ submission.id }`, { method: `PATCH`, body: { type: `reviewSubmissions`, id: submission.id, attributes: { submitted: true } } } )
    log( PLATFORM, TARGET.version, `submitted for review` )

}

log( `done` )
