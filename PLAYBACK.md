# Direct playback and deployment

The browser uploads to object storage with a short-lived PUT URL. Playback, seeking and downloads go to storage or the original provider. The apps still serve pages, authentication, lists, metadata, signing and folder synchronization. These requests consume hosting resources. No code change guarantees a free tier.

## Before deploying

1. Replace previously committed B2 keys. Set B2_ACCESS_KEY_ID_2, B2_SECRET_ACCESS_KEY_2, B2_ENDPOINT_2, B2_REGION_2 and B2_BUCKET_NAME_2 in the server environment handling uploads. Configure the corresponding _1 variables if you use a second account. Keep credentials out of NEXT_PUBLIC variables.
2. Set NEXT_PUBLIC_BACKEND_URL to the Express origin when using Render. Otherwise Next handles the API. Set the server session secret and admin password. Keep the bucket private.
3. Configure the bucket to allow the frontend origin to perform GET, HEAD and PUT. Allow Range and Content-Type and expose Content-Range, Accept-Ranges, Content-Length and ETag. Check that the actual browser preflight succeeds with your storage account.
4. Migrate any files previously stored only in the Next server's temporary filesystem to B2 under their existing storage keys before switching. Retired local byte-serving endpoints no longer return files.
5. Deploy the frontend and backend together. A blocked storage request should show a failure. Do not enable a server relay to work around provider restrictions.

## Release checks

Run `node scripts/check-direct-media.mjs` from the repository root. This checks for known relay paths. Run both workspace builds and the frontend type check with the project's dependencies installed.

In browser network tools, upload a small file, play it, jump near the end, and download it. Verify that the PUT and media GET requests go straight to storage. Check for 206 responses to valid range requests. Repeat with a blocked storage origin and confirm neither app accepts file bytes. Avoid sharing network logs containing signed URLs.

Check a Drive share and an external embed on a phone and desktop. The provider iframe should appear only after permission. A direct video or thumbnail can still contact its host. Providers see client IP addresses. Access restrictions, unsupported codecs and cross-origin policies can prevent playback. Use the original provider link when embedding is disabled.

The suggestions shelf ranks the available list in browser memory. External artwork is off by default there. The rest of the app retains its existing watch history and progress features.

## Native playback from a shared Google Drive folder

Set `GOOGLE_DRIVE_FOLDER_URL` on the Render backend to the complete folder link. Include any resourcekey. Remove a conflicting `GOOGLE_DRIVE_FOLDER_ID`, redeploy and sync the folder again. Neither frontend needs Google credentials. The backend can read public folder HTML without an API key.

Automatic mode tries direct browser playback first. Existing player preferences are respected. Google can return a sign-in prompt or download confirmation instead of video. The browser also needs to support the original file codec. When direct playback fails, choose Drive Preview or use **Play a local copy** to select the same video from your device. If necessary, download it from Google first where permitted. Selecting a file creates a temporary browser URL without uploading the video. The app uses the current Drive item's watch history settings.
