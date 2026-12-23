# Matchday: a fan offer engine for the Seattle Seawolves

Six fans left eight carts. This shows a marketer the pitch from the seats each fan almost bought, suggests one offer
with its reason, and sends nothing until a person approves it. The fan's link opens the same view.

![Stadium](docs/stadium.jpg)

## Run it

Node 22.6 or newer. In PowerShell:

```powershell
npm install
npm run build
npm start
```

Open http://127.0.0.1:3000. `npm test` runs the 20 tests, `npm run typecheck` checks the types.

Email and push are simulated, and no real message can leave. Everything works without any key. To have Claude draft the
wording, copy `.env.example` to `.env.local` and put a key in it.

| Page | What it is for |
|---|---|
| `/` | The stadium. Pick a light or a ticket, review from the seat |
| `/list` | The same reviews with no 3D. Opens by itself when 3D is not available |
| `/control` | What was suggested, sent, stopped and why. The stop switch and the "make the next send fail" test |
| `/seat/<token>` | What the fan sees, reached from an approved offer |

**A two-minute tour.** Open F-511 and approve it. Press "Open the fan's link", buy, then go back: the empty seats are now
taken. Drag the clock to +2 hours to wake F-204. Open F-333 to see an offer the engine refuses to send.

## A. How it decides

**Who gets an offer.** Carts are merged per fan and match first, so F-204's web and app carts become one message, not
two. A guest cart joins an account only on an explicit email match. Then seven checks run in order: the club is live, the
match is ahead, the fan has not bought, the section has seats, the fan agreed to a channel, there is no season pass, and
four hours have passed. The first failure is the reason shown.

**Which offer.** Full price is the default. The Lower Bowl is 88% sold and the Club 97%, so a discount there gives money
away. A 10% single-use code goes only to a first-time buyer, in a section under half sold, a full day after they left. A
marketer can change it, never above 15%. A regular who uses the club shop gets a shop add-on instead. A season-pass
holder with $540 of Club seats gets a phone call, because a person should check what the pass covers.

**Which channel.** Only one the fan agreed to. If the last cart came from the app and push is allowed, push. Otherwise
email first, then push.

**The extra offer.** A full-price reminder is weak alone. The view from the seat gives the fan a reason to come back and
costs no margin.

**Deliberately not built.** Seat upgrades: the better sections are nearly full. Match-pass pricing: the data has no pass
price. Automatic sending: approval is the safety net until results justify removing it. Sign-in, a real database and a
real checkout: needed before this leaves a laptop, not needed to judge the rules.

**Next.** Real email and push providers, staff sign-in, live sell-through with an age limit, then a hold-out group.

**A second trigger.** A trigger is one object: an ID, a wait time and a function that proposes an offer
(`engine/triggers.ts`). Merging, checks, consent, approval and the send log do not change. A test plugs in "bought from
the shop, never bought a ticket" without touching the engine.

## B1. Is it working, and what could go wrong quietly

**Are the offers good?** Count recovered revenue minus discount, against a group of similar fans who get nothing.
Without that group, a fan who would have come back anyway looks like a win. The hold-out is not built. The control page
does count each step from suggested to bought, plus every edit and rejection with its reason. If marketers keep changing
one kind of offer, that rule is wrong.

**What could send something bad unnoticed?**

| Quiet failure | What catches it now | Still open |
|---|---|---|
| Fan bought at the box office, and the sync is late | A purchase is checked again at the moment of sending | Nothing knows how old the data is. Sends should stop past an age limit |
| Sell-through is stale, so a code goes to a full section | Sold-out and 50% rules run again at sending | Same age limit |
| Two people approve at once, or a page is out of date | One message per fan and match. What was on screen must equal what is sent | The log is a file. It needs a database before two servers run |
| The message goes out, but saving that fails | It stays "not confirmed", can never be sent again, and shows on the control page | A person has to ask the provider |
| Claude, or a tired marketer, promises something the offer does not include | Free text never holds the offer: the system writes that line from the approved offer. A checker then refuses any talk of money, codes or pressure in the rest | The checker is a word list, so an unusual phrase could pass. A person still reads every message |
| The provider accepts a message and never delivers it | Failed and unconfirmed sends show on the control page | Delivery receipts, and an alert that reaches a person |
| People approve without reading | Rejections and edits are counted | A sudden 100% approval rate should raise a flag |

**The fastest signals:** a rule that suddenly stops holding anyone, more messages than usual in an hour, and a staff
member's own cart that should get one offer a day and does not.

## B2.

_Left blank on purpose. The challenge asks for this answer without AI help. Varun writes it._

## C. AI usage log

_Drafted by Claude Code from the actual session. Varun: check each line, and fill in the brackets in your own words._

1. **Reading the first version.** Asked Claude Code to read the challenge and my first build. It ran the app and found that
   Approve returned HTTP 400 on Windows, because the save path was built from a URL. Kept: the finding, and a test that
   saves in a folder with a space in its name.
2. **Choosing the idea.** Gave it a guide for a 3D concert stadium and asked for it mapped to this site. It proposed
   sending the view from the seat as an offer that costs no margin, and leaving out seat upgrades and match passes because
   the data does not support them. [Varun: what you agreed with, and what you would have done differently]
3. **Wording inside the product.** Claude can draft the message. It gets the section, seat count and offer, and no fan ID,
   price or history. The offer line is not Claude's to write: the system adds it. A checker refuses talk of money, codes or
   pressure in the rest, and the template is used instead. Tested against a fake server only: no live call has been made yet.
4. **Agent task: build the whole thing.** Guardrails: a written spec approved first, the old version copied aside, nothing
   deployed, no real sends, no money spent on images, and nothing called done until seen on screen.
   Rejected or redone along the way:
   - A test that could never fail. Replaced with one that sends twice in a week and expects a refusal.
   - After a failed send, an old full-price offer stayed stuck while its reason had moved on to a 10% code. Found by
     dragging the clock, fixed, and now a test.
   - The played match still showed a full crowd, because two crowd shaders were sharing one compiled copy. Later I
     chose to show the match and crowd there anyway, so every seat has something to watch.
   - Lounge stools that blocked the seats the page is about.
   - "Finished" was not finished. A second agent, told to read the code and distrust the notes, rejected the build. If saving
     failed just after a send, the fan could get two messages. The fan's page also carried every fan's data in its scripts.
     And "half off" passed the wording checker. The first two are fixed, and each has a test.
   - The wording checker failed a second time ("your seat for a fiver"). Adding more words to a list was the wrong idea, so
     the design changed: nobody types the offer any more, the system adds it.
   - The checker failed a third time. My exception for "kick things off" also hid "kicking 20 percent off". Exceptions are now
     exact phrases, and a test tries to sneak ten kinds of amount past each one.
   - [Varun: anything you rejected or changed yourself]

## Notes

- **Speed.** At 1920 by 1080 on an Intel Arc 140V laptop: 49 to 60 frames a second over several runs, first live frame in 1.5
  seconds once the server has answered its first page. To hold that frame rate, the 3D picture is drawn at 68 to 92% of full
  resolution: it gets softer before it gets slower. To check it on your machine, type `stadium.stats()` in the browser console.
- **Assumptions.** A shop add-on can share the ticket checkout. The clock slider moves time for the demo only. One club, and
  only the Seawolves are live.
- **The stadium is a concept**, not the Seawolves' ground. The data names a section, never a seat, so placement is
  illustrative.
- **Painted stills.** Open `/?clay` and press O to export four camera views. Paint over them, save them under the same names
  in `public/shots/`, and restart. They sit exactly over the live scene and fade when the view moves.
