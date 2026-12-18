# Flicksy redesign: audit, direction, hypotheses

18 Dec 2026. Screenshots of the version before the redesign are in `docs/redesign/before/`. They were captured at 375, 390, 430, 768 and 1440 px, with the host and a guest in separate browser contexts, using the fictional demo catalogue. Screens: home, empty lobby, join, lobby with two people, guest lobby, ballot, waiting, reveal (host and guest), decided, and no-match. `node scripts/screens.mjs <dir>` re-captures every screen.

Claude reviews screens only with demo films. The TMDB terms forbid using their posters and synopses with AI systems (D-014), so real-poster screens are for Rigved's eyes.

## Honest assessment of what existed

The multiplayer core is solid, and it is the hard part to get right:
- atomic seats and refresh-safe votes
- server-side tally and strict privacy
- tested recovery paths

The experience on top of that core is a form. It works, and nobody would send it to a friend for how it feels.
- **The home page** is a headline, a text field, a collapsed panel and a button, floating in a dark void. On desktop that void is 60% of the screen.
- **No movies appear** before the ballot. The product never says "movies" with a picture.
- **The ballot** shows the film as a small grey box. The poster sits in a short banner, with the title repeated below it.
- **The reveal**, the emotional payoff, is the same paper ticket as the invite, with the same weight.

## The 15 most significant weaknesses

O = observed in the screenshots or code. H = an unvalidated hypothesis about user behaviour.

| # | Pri | Type | Weakness |
|---|---|---|---|
| 1 | P0 | O | **The landing page communicates nothing visual.** There is no poster, no friends and no picture of the outcome. The value only comes across by reading a sentence, and desktop is mostly empty space. |
| 2 | P0 | H | **No-match rates climb steeply with group size.** With independent votes, a 25% chance of No and a 15% chance of Seen per film, ten cards fail entirely 25% of the time for 4 people, 45% for 5 and 62% for 6. Groups that share taste do better, but the risk lands on exactly the 5-friend scene we design for. (Analysis below.) |
| 3 | P0 | O | **The ballot under-uses the poster.** It shows a 16:9 crop banner, then the title again, and the blurb pushes the buttons down. Desktop has no keyboard shortcuts and phones have no swipe. The ballot is the most-used screen and the least designed. |
| 4 | P0 | O | **The reveal has no moment.** It is the same layout as every other screen, with no poster and no transition. "One wants this and one is happy with it" is honest, but it is presented like a receipt. |
| 5 | P1 | O | **Creating a room asks two questions before the button:** a name, then filters. Both are optional. They make the first tap look like work, and a forgotten name can't be changed later. |
| 6 | P1 | O | **The tri-state genre chips need a paragraph of instructions** ("tap once…, twice…, again…"). Hard limits (language, length, ruled-out genres) and soft nudges (mood) look identical. |
| 7 | P1 | O | **The lobby feels like a settings page.** Members are grey rows with initials. The QR code takes up half the phone screen, although phones rarely scan their own screen. On a laptop, which is the shared screen in our scene, the QR code is small. |
| 8 | P1 | O | **"Invite friends" falls back to copying on desktop and has no WhatsApp path,** although WhatsApp is where the link goes in India. |
| 9 | P1 | O | **The waiting screen is static.** It shows "1 of 2 finished" and two rows. Nothing moves, so it is unclear whether it is live. |
| 10 | P1 | O | **No-match recovery reads like an error report.** "Of 10 films, 10 got at least one No" is accurate, but it shifts blame, and the next action looks like a form. |
| 11 | P1 | H | **The decks ignore language balance.** With any language selected, two-thirds of the cards are English, simply because the pool is two-thirds English. An Indian hostel group likely expects a real mix. |
| 12 | P1 | O | **Guests have no path to hosting.** After a decision, guests see "Start a fresh room" but nothing invites them to run their own night. There is no voluntary way to share the result. |
| 13 | P2 | O | **Link previews are bare.** WhatsApp shows "Flicksy movie night" with no image, which is weak for the moment a friend decides whether to tap. |
| 14 | P2 | O | **The type system is mixed.** Didot (only on Apple devices) falls back to Georgia on Android, the main platform in India. The look changes across phones, and the sans is the default system font. |
| 15 | P2 | O | **Demo mode is visually broken.** Demo posters point to missing files, so every demo card is a text card. That makes demos and tests look worse than the real product. |

Also noted, below the top 15:
- The guest join screen buries the "you're invited" moment in a paper card.
- There is no visible feedback when a vote saves.
- The "Seen it" button sits next to Undo, which risks mis-taps.
- Small-caps labels overflow at 320 px.

## The no-match problem in numbers

Model: everyone votes independently. Each person says No to a film with probability *p*, Seen with *s*, and Fine or Want otherwise. A film survives only if nobody says No or Seen: (1−p−s)ⁿ. The deck fails if none of the 10 survive.

| Seen / No | 2 people | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|
| 5% / 15% | 0% | 0% | 1% | 2% | 5% |
| 5% / 25% | 0% | 1% | 6% | 16% | 29% |
| 15% / 25% | 1% | 9% | 25% | 45% | 62% |
| 15% / 35% | 6% | 26% | 52% | 73% | 85% |

What this means:
- **The most effective fix is to show films each person is less likely to reject.** That means relevance, not more cards.
- **"Seen it" counts as much as No.** Well-known films raise *s*. Telling people that "Fine" means "happy to rewatch" matters, because it moves rewatchers out of *s*.
- **The second round should learn from the first.** Recovery that deals another random ten has the same odds as round one. A second deck steered by the group's aggregate reactions should do better. `npm run simulate` tests that (D-017).
- **We do not soften the veto.** A No stays a No. Softer options, such as a "mild dislike" or a deck size adapted to the group, are recorded as hypotheses, not shipped.

## Three design directions considered

1. **"Late show"** (chosen). This evolves the existing charcoal, warm paper and lime into a recognisable system:
   - Posters carry the colour, and the chrome stays quiet.
   - Ticket-stub details appear where they mean something: perforations on the result, "ADMIT 5", seat numbers in the lobby.
   - Bodoni Moda serves as the editorial display face and Bricolage Grotesque as the friendly, slightly quirky UI face.
   - Motion is fast and physical: the cards have weight, the reveal has one deliberate beat, and nothing loops forever.
2. **"Neon marquee."** Saturated gradients, glow and marquee lights. It is fun in screenshots, but tiring at 11 pm, garish next to real posters, and it reads as generic AI-made design. Rejected.
3. **"Paper zine."** A light, off-white editorial layout with collage. It is distinctive and shareable, but too bright in a dark room with a projector and a group on phones, and posters look worse on paper white. Rejected for the core flow. Some of its typographic confidence lives on in the headlines.

"Late show" wins on four counts:
- It suits the context: a dark room and phones at 11 pm.
- It lets real posters do the work.
- It keeps the brand we already have instead of restarting.
- Its interactions (cards, seats, tickets) come from cinema, so they need no explanation.

## Five hypotheses for the first 100 users

1. **A poster-led landing page raises first-visit room creation.** Measure created ÷ home views (`home_view` → `room_created`), before against after. Invalidated if there is no clear lift across 100 or more visits.
2. **Swiping is used by at least 30% of voters, and decks finish faster without more mis-votes.** Measure the swipe share of votes, the median seconds per card, and the Undo rate.
3. **A second round steered by the first finds a match more often than a fresh random ten.** Compare the round-2 no-match rate with and without steering (A/B by room seed).
4. **Guests who see "Host your own movie night" after a decision come back as hosts.** Measure rooms created with `from=guest`, divided by guests who reached a decision.
5. **Five- and six-person groups hit no-match far more often than pairs.** Measure no-match per round by group size. If six-person groups fail more than 30% of first rounds, a bigger deck or a mild-dislike option becomes worth the extra complexity.
