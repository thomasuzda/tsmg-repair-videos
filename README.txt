TSMG Repair Videos

Public site: https://thomasuzda.github.io/tsmg-repair-videos/

One page. It shows every video listed in docs/catalog-data.js, newest first
(the last entry in the list appears at the top). Each video plays in place and
has Approve, Needs work, Notes and Download.

To add or replace a video:
1. Put the MP4, poster JPG and credits in docs/media.
2. Add or update its entry in docs/library.json, and write the same data to
   docs/catalog-data.js as: window.REPAIR_LIBRARY = {...};
3. Delete the old version's files from docs/media.
4. Change the ?v= value on catalog-data.js in docs/index.html.

Only add videos that are ready for approval. Drafts do not go on this site.
Approvals and notes are stored in the shared notes service, keyed by video id,
version and the MP4's SHA-256, so a new version starts as not approved.
