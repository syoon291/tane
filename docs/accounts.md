---
owns:
  - account.js
  - account-view.js
  - account-config.js
  - scripts/set-account.mjs
  - scripts/account-rules.mjs
  - tests/account.test.mjs
status: current
---

# Accounts

tane can keep what each person writes in their own account on the owner's backend (Supabase, Tokyo; the private repo `syoon291/backend` holds its schema, access rules and privacy note), the same way genki does. The phone keeps its own copy (IndexedDB) and works with no signal; the account is a second copy, merged record by record like the notes sync to tane-data ([sync.md](sync.md#notes-sync)).

Only the owner's own stores travel: notes, own ideas, days, marks, visits, collections and their items, own verses, verse choices and memorizing cards, ambiances, songs and the delete tombstones (the backup's file stores in `backup.js`, the same set a backup and the notes sync carry). The library is source content: it is never sent as records (`account.js` refuses the `library` and `meta` stores whatever the caller passes, and a test proves it).

## Turned on by config

`account-config.js` holds the project address and its **publishable** key. Both are public by design: the key can do nothing without a signed-in person, and the database shows each person only their own rows. While both are empty (how tane ships today), tane shows no Account section and makes no account calls.

Once the owner's project exists, `scripts/set-account.mjs` (given the project address and its publishable key; usage in the script's header) writes both and adds the address to the CSP's `connect-src` in `index.html`; that lands in its own small PR. `scripts/check.mjs` (rules in `scripts/account-rules.mjs`) fails if only one is set, if the address is not a `*.supabase.co` project, if the key is anything but a publishable key (a secret or legacy key is refused: the service key never enters this repo), if the CSP's `connect-src` does not match the config exactly, if any module but `account-config.js` names a Supabase address, if any module but `account.js` calls the backend (`/auth/v1/`, `/rest/v1/`), or if any module but `account-view.js` imports the config.

## Signing in

Invite only, no passwords. The Account section of the Data sheet shows the privacy note (what is kept, who can see it, where it is, how to export and delete) and asks for the email the owner invited, with a box to tick that the note was read. **Email me a code** asks the sign-in service for a code with `create_user: false`, so it never makes an account: an email that was not invited gets "That email has not been invited". The person types the 6-digit code from the email (`one-time-code` autofill works on iPhone).

The code is the main way in because a link in an email opens Safari, which keeps its own storage, not the home-screen app. The email's link still works in a browser: it lands on tane with the tokens in the URL hash, which `app.js` takes out of the address bar (`history.replaceState`) before anything else runs, then `acceptSignInLink` turns them into a session, but only after asking "Sign in to tane as <email>?": anyone invited could send a link that signs in to their own account, and a phone signed in that way would offer to send its data there.

The session (`{ accessToken, refreshToken, expiresAt, user: { id, email } }`) lives only in the device-only database `tane-device` ([data-flow.md](data-flow.md#stores)) as `accountSession`, so it is never in a backup, an export or the synced file. Tokens only ever go into request headers. The access token is refreshed a minute before it expires, and once more on a 401; a refresh the service refuses (400/401/403) forgets the session ("You are signed out. Sign in again.").

## Sync

`cloudSync` in `account.js` (pure, fetch passed in, unit-tested in `tests/account.test.mjs` against a mocked backend):

1. Pulls every row of the person's `tane.records` (`Accept-Profile: tane`; one row per record of one store, 1000 a page, ordered by store and key).
2. Turns them into stores (`rowsToStores`: a row marked `deleted` becomes a tombstone) and merges them with the device's dump using tane's own merge: `merge.js` `mergeStores` with `progress.js` `RESOLVERS` (visits combine with `combineVisits`, days with `combineDays`, songs with `combineSongs`), exactly as the notes sync does.
3. Turns the merge back into rows (`storesToRows`: a record's `edited_at` is its `editedAt`, else `createdAt`; a tombstone is a row only when no live record has its key) and uploads only the rows that differ from what was pulled (`rowsToPush`, comparing with object keys sorted), 500 a call, through `tane.push` (`Content-Profile: tane`). That backend function writes a row only when its `edited_at` is at least as new as the stored one, so a device that pulled a moment before another device saved never overwrites the newer edit.

Then `account-view.js` applies the merge here like the notes sync: `diffStores`, then `db.applyChanges` (a record edited during the sync is left alone and goes out next time). When something came down, `notesPending` is set so it goes on to tane-data with the next notes sync. Rows of a store this tane does not know are never uploaded over. A sync never deletes a row on the server: deletes travel as tombstone rows.

- **Linking**: a device is linked to the account its data was synced with (`accountOwner`, the person's id). The first sync on a device asks before sending its data up ("Send what you wrote on this phone (N records) to the account ...?"); right after signing in it runs at once.
- **Another account on the same phone**: a device linked to one account never syncs into another. Signed in as someone else, the section says so and offers **Erase this phone's data...**, after which that account's data comes down. Signing out keeps the phone's data and its link.
- **Another tab**: if another tab erased the phone or linked it to an account while a sync was running, the sync stops before applying anything ("This phone's account changed while syncing").
- **Daily sync**: on open (online, not the demo), a signed-in, linked device syncs once a local day (`reloadDue` from sync.js). A failure is kept as `accountSyncError` and shown in the Account section and on the Mine tab's sync line ("Account sync failed", with Open Account). The next good sync clears it. **Sync now** runs it by hand.
- **Beside the notes sync**: the GitHub notes sync to tane-data ([sync.md](sync.md#notes-sync)) stays as a fallback. Both merge record by record with the same rules, so running both is safe. Neither ever runs in the demo (`?demo=1`).

## Erase, delete, export, sign out

- **Erase** (offered after sign-out, after deleting the account, and for a phone linked to another account) empties the owner's stores and tombstones, the cached library, and the tane-data link with its sync and widget state (`githubToken`, `notes*`, `widget*`), plus the account link. The token reaches the owner's private repo, so it must not stay on a phone handed to someone else.
- **Delete my account...** confirms, calls the backend's `delete_my_account()` (public schema), which removes the person and every row they own in every app, forgets the session, then asks whether to erase this phone too. Kept data stays linked to the deleted account, so it can never sync to whoever signs in next, only be erased.
- **Export** is the existing Export backup in the same sheet: everything the person wrote.
- **Sign out** first sends the latest edits up (a quiet sync, on a linked device), tells the sign-in service (best effort), forgets the session on this device, then offers to erase; the erase prompt says whether the account has everything, the last sync failed, or the data was never sent. Kept data stays linked to this account.

## Not collected

Only the email address and what the person writes. No analytics, trackers or error reporting; the page loads no third-party code (CSP: [sync.md](sync.md#content-security-policy)).
