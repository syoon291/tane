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

The session (`{ accessToken, refreshToken, expiresAt, user: { id, email } }`) is stored only in `tane-device` ([data-flow.md](data-flow.md#stores)) as `accountSession`. It never enters a backup, an export or the synced file. The access token goes in request headers. Refresh sends the refresh token in the request body a minute before expiry or once more on a 401. A refused refresh (400/401/403) removes only the matching session.

The Account sheet ties each action to the displayed owner, sign-in and phone data generation. Verification by code or email link rechecks them after the network response. Device updates compare the owner, user and refresh token in the same transaction as the write. This protects a newer sign-in, even for the same person, from a delayed verification, refresh, deletion or sign-out.

## Sync

`cloudSync` in `account.js` (pure, fetch passed in, unit-tested in `tests/account.test.mjs` against a mocked backend):

1. Pulls every row of the person's `tane.records` (`Accept-Profile: tane`; one row per record of one store, 1000 a page, ordered by store and key).
2. Checks that each known row matches its payload's key and appears only once. A row marked `deleted` becomes a tombstone. A bare deletion can use the row key and edit time. The app checks both sets of stores with the [backup validator](data-flow.md#backup) before merging or uploading. Malformed data stops sync. The merge uses `mergeStores` and the same visit, day and song resolvers as the notes sync.
3. Turns the merge back into rows (`storesToRows`: a record's `edited_at` is its `editedAt`, else `createdAt`; a tombstone is a row only when no live record has its key) and uploads only the rows that differ from what was pulled (`rowsToPush`, comparing with object keys sorted), 500 a call, through `tane.push` (`Content-Profile: tane`). That backend function writes a row only when its `edited_at` is at least as new as the stored one, so a device that pulled a moment before another device saved never overwrites the newer edit.

Then `account-view.js` applies the merge here like the notes sync: `diffStores`, then `db.applyChanges` (a record edited during the sync is left alone and goes out next time). The first applied change queues `meta.notesPending` in the same transaction as the restored records, including tombstone-only changes. If the transaction aborts, both the records and the marker roll back. Rows of a store this tane does not know are never uploaded over. A sync never deletes a row on the server: deletes travel as tombstone rows.

- **Linking** requires an interactive sync. The confirmation counts distinct rows from `storesToRows`, including deletion markers. A deletion alone requires consent. An empty device skips the prompt. Cancelling leaves the device unlinked.
- **Ownership** is reserved before the first upload or before applying a download if nothing needs uploading. The device writes `accountOwner` only if the sign-in is unchanged and no owner exists. A failed upload keeps that reservation because the server may already have accepted records. A 401 retry uses the originally approved snapshot.
- **Last synced** advances only if the server confirms every attempted write, the local merge completes and a fresh snapshot of all owner stores matches the merge. An incomplete sync keeps the previous time so the next daily check can retry.
- **Another account on the same phone**: a device linked to one account never syncs into another. Signed in as someone else, the Account section hides the previous account's last-synced time and automatic sync error (showing `not yet`), warns about ownership, and offers **Erase this phone's data...** instead of Sync now; Mine's sync line shows the same warning across reloads with an Open Account button. Signing out keeps the phone's data and its link (and the erase prompt notes when the phone's data belongs to another account).
- **Another tab** checks the account before each page or upload batch and verifies ownership when saving status. Local writes, library reloads, imports and sync check the erase generation inside their IndexedDB transaction. An old tab must reload after erasure. Requests the server already accepted cannot be recalled.
- **Daily sync**: on open (online, not the demo), a signed-in, linked device syncs once a local day (`reloadDue` from sync.js). A failure is kept as `accountSyncError` and shown in the Account section and on the Mine tab's sync line ("Account sync failed", with Open Account). The next good sync clears it. **Sync now** runs it by hand.
- **Beside the notes sync**: the GitHub notes sync to tane-data ([sync.md](sync.md#notes-sync)) stays as a fallback. Both merge record by record with the same rules, so running both is safe. Neither ever runs in the demo (`?demo=1`).

## Erase, delete, export, sign out

- **Erase** takes a snapshot of the owner stores before asking for confirmation. It checks the owner and sign-in before unlinking the private repository and removing the sync and widget keys. Inside the clear transaction it checks the data generation and compares every owner store to the confirmed snapshot. An intervening edit aborts the clear. If that happens, the repository stays unlinked and the data stays tied to the old owner. A successful clear removes the notes, tombstones, library and metadata before releasing ownership. Erasure uses only reads, deletes and clears so it works at the storage limit. Even if releasing ownership fails, the app discards the old in-memory data, clears local filters, scroll positions and preferences, and closes the player.
- **Restoring after sync** refreshes Mine immediately after the transaction commits, even if saving the last sync time to the device later fails.
- **Delete my account...** confirms, calls the backend's `delete_my_account()` (public schema), which removes the person and every row they own in every app, forgets the session, then asks whether to erase this phone too. Kept data stays linked to the deleted account, so it can never sync to whoever signs in next, only be erased.
- **Export** is the existing Export backup in the same sheet: everything the person wrote.
- **Sign out** tries a final sync on a linked phone, contacts the sign-in service if possible, and forgets the matching session. It checks the phone again after logout. Only a confirmed sync that still matches the phone gets the saved-copy message. Otherwise the erase prompt warns that unsynced edits will be lost. Choose **Cancel** to keep the data and export a backup. If the phone cannot check its data, it skips the erase prompt. Kept data retains its existing ownership.

## Not collected

Only the email address and what the person writes. No analytics, trackers or error reporting; the page loads no third-party code (CSP: [sync.md](sync.md#content-security-policy)).
