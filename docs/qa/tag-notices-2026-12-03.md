# Tag notices lead with the customer (Dec 3, 2026)

Owner: "when someone tags someone and they get a notification on the phone it shows the message
which is great but its hard to see what customer its for, is there any way to have tags show the
most important info like the customer name and the message?", then "go on all 3".

## What was wrong

A tag's notice had the writer first and the customer last: "Brian Folden mentioned you on Ticket
#6058 Legacy Auto Network" (a real title on the live database, 63 characters). A phone shows only
the start of a notice's title, so the customer was the part cut off. A tag on an opportunity named
the opportunity and no customer at all ('… mentioned you on opportunity "Courthouse roof"').

## What it is now

The title is the customer, then the place. The body is who wrote it, then the message. The bell
and the phone show the same two lines.

1. A ticket (its note, and the ticket's contact log): "Legacy Auto Network · Ticket #6058", body
   "Brian Folden: Leak by the north drain …".
2. An opportunity (its timeline comment, and its old Notes box where it is still saved): "Bell
   County · Opportunity: Courthouse roof". An opportunity with no customer leads with
   "Opportunity: …".
3. A customer's own Notes: "Bell County · Customer notes".

Extra spaces inside a name are closed up. A long message is still cut at 1,000 characters. The
words are `mentionTitle`, `mentionNoticeBody`, `opportunityWhat` and `CUSTOMER_NOTES_WHAT` in
`src/lib/mentions.ts`; the customer of an opportunity is read by `accountName` in
`src/lib/mention-notify.ts`, and a failed read only drops the customer from the title, the notice
still goes. Notices sent before today keep their old words.

## Proof

`src/lib/mention-notice-dec03.test.ts`, and the older mention tests updated to the new words. In a
browser, on a temporary customer whose name had two spaces in it, a temporary ticket and a
temporary opportunity, the test login tagged itself (its own notices are on, its email off and it
has no phone): a ticket note, an opportunity comment and the customer's Notes each said "told 1
person", and the three notices on the live database read "ZZ Temp Tag Test · Ticket #6080",
"ZZ Temp Tag Test · Opportunity: ZZ Temp tag opportunity" and "ZZ Temp Tag Test · Customer notes",
each with "Claude: " and the message as the body. The phone notice is sent from the same title and
body (`notify` in `src/lib/notify.server.ts`), but no phone was used: how many characters a phone
shows depends on the phone. Everything temporary was removed and the ticket number put back.
