# Five-phone test

The first real test of Flicksy: one actual movie night, real friends, their own phones. About 15 minutes plus the film.

**The question we're answering:** do five friends settle on a film in under three minutes, without arguing, and actually watch it?

## Before the night (5 minutes, Rigved)

- [ ] Pick a night you'd watch a film anyway. Don't stage it.
- [ ] 4 friends plus you. At least one on Android and one on iPhone if possible. Mixed Wi-Fi and mobile data is good.
- [ ] One screen for the film (laptop or TV) with at least one streaming service logged in.
- [ ] Don't explain the app beforehand. The pitch PDF is fine to share, but the link should do the explaining.
- [ ] Have this page open on your laptop to take notes.

## On the night

**You are the host and the observer.** Watch faces and thumbs, not your own screen. Don't help unless someone is truly stuck. When you have to help, write down what you said.

1. **Start (you).** Open https://flicksy-wheat.vercel.app on your phone. Leave filters alone unless the group asks for something ("no horror"). Tap **Start a movie night**. Note the time.
2. **Invite.** Tap **Invite friends** and send the link to the group's WhatsApp. Anyone in the same room can scan the QR code instead.
3. **Join.** Note who joined how (WhatsApp link or QR) and anyone who hesitated.
4. **Vote.** When everyone shows up in the lobby, tap **Start voting**. Note the time.
5. **Result.** Read the pick out loud. Ask "OK?" If yes, tap **We're watching this**. If not, tap **None of these** and let the app run another round.
6. **Play.** Start the film. Afterwards, answer "Did you start it?" in the app.

## What to write down

| When | Note |
|---|---|
| Start time (room created) | |
| Everyone in the lobby | |
| Voting started | |
| Everyone finished voting | |
| Film confirmed | |
| **Total minutes: created → confirmed** | |
| Film picked, and was it from "See more"? | |
| Rounds needed (1 = first deck worked) | |
| Did you actually watch it? Whole film? | |

**Moments to watch for** (tick and add a word or two):

- [ ] Someone couldn't open the link, or it opened inside WhatsApp oddly
- [ ] Someone asked "what do I do?" (which screen?)
- [ ] Someone hesitated over **No** vs **Fine by me** vs **Seen it**
- [ ] Someone tapped Undo
- [ ] Someone saw "Didn't save" or "Reconnecting"
- [ ] A slow or missing poster
- [ ] Someone waited a long time for one slow voter
- [ ] Anyone tried to guess who vetoed a film
- [ ] The group argued about the result anyway
- [ ] Someone said "I've never heard of half of these"

## After the film (3 questions, one per person, in their words)

1. Where did you feel like closing the link?
2. Would you use this again, honestly? Why or why not?
3. Who would you send it to next?

## Bring back to Claude

Paste your notes and answers into the chat as they are, no need to tidy them. Say what time you created the room. With your OK, Claude will read that room's timings from the production database (read only). It looks only at times and counts, never at who voted what.

**What counts as success:** created → confirmed in under 3 minutes, one round, nobody argued, and you watched the film. Anything less is still useful: it tells us what to fix first.
