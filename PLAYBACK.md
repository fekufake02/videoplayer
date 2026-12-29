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

1. Enable Google Drive API in Google Cloud. Create a **separate browser key**. Restrict it to Google Drive API and the exact HTTPS websites serving your player on Vercel and Render, including any custom domains. Avoid shared hosting wildcards. Monitor Drive quota.
2. Set `NEXT_PUBLIC_GOOGLE_DRIVE_API_KEY` on **both frontend builds** and rebuild. This key is visible in the client bundle. Never copy your private server key here. Keep `GOOGLE_DRIVE_API_KEY` on the Render backend for folder listing.
3. Set `GOOGLE_DRIVE_FOLDER_URL` on the backend to the full shared folder URL including any resourcekey. Clear a conflicting `GOOGLE_DRIVE_FOLDER_ID`. Redeploy the backend and sync the folder again to update existing records.
4. Choose Automatic or Native Drive Player. A saved Google Drive Preview preference still takes priority. In the browser network panel, look for a request to www.googleapis.com/drive/v3/files/… with alt=media. Verify playback and seeking with a public, downloadable H.264/AAC MP4. A successful range request returns HTTP 206 with a Content-Range header. Keep full request URLs out of screenshots and logs.

The native player contacts Google directly. No browser key means only the web download links are attempted. If the API rejects a request, the player also tries the web links with any per-file resource key. A native video element cannot supply the custom Drive resource-key header. A shared folder listing alone does not guarantee anonymous file downloads. Restricted files, quota limits, confirmation pages and unsupported codecs can still require Drive Preview.

References — [Drive downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads), [link-shared files](https://developers.google.com/workspace/drive/api/guides/resource-keys), [API key restrictions](https://cloud.google.com/docs/authentication/api-keys).
