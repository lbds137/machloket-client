# Driving the message box from a browser script

- `#typebox` is itself the editable element (`contenteditable="true"`); there is no editable child.
- Before typing again, set `tb.markdown.txt = ""`, or `gatherBoxContents` sees no change and skips `boxupdate`.
- Put the caret at the end. `onUpdate` reads only up to the caret, so a slash query finds nothing otherwise.
- With the suggestion list open, the first Enter picks and (on desktop, where Enter sends) the second one sends. Escape walks out layer by layer: if the suggestion or option popup (`#searchOptions`) is open, the first Escape closes it and the next Escape closes the command view. A chosen value and its upload are lost when the view closes.
- A command with a file is a JSON `POST /interactions` of `type: 2`: request the slot (`POST /channels/:id/attachments`), `PUT` the file to the returned upload URL, then name the file in `data.attachments[]`. It is never multipart.
