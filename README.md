# One Truth, One Lie

A small team guessing game. GitHub Pages serves the static website in `docs/`; Supabase stores the rounds, statements and votes. No build step.

## Test without an account (default)

When the Supabase config is empty, the site uses IndexedDB in the host’s browser and WebRTC for guest connections via PeerJS signaling. Keep the host tab open and the computer awake. Test with two separate browser profiles or devices; opening another tab in the host profile will not create a guest. Restrictive networks can block WebRTC; for always-on rooms use Supabase below. Clear the host’s site data to delete saved test rooms.

## Optional: set up the cloud database

1. Create a new project at https://supabase.com. Under Authentication settings, enable **Allow anonymous sign-ins** (not just the public API key). No email signup is needed.
2. In the project's SQL Editor, paste and run `database.sql` **once**. This creates private tables and an authenticated function in the public schema. Leave `team_game` out of your Data API's exposed schemas; `public` must be exposed.
3. From the project's Connect dialog / API settings, copy the project URL and **publishable key** (or legacy **anon** key) into `docs/config.js`. Never use a secret key, database password or `service_role` key in the website. The config is public by design.

## Publish on GitHub Pages

1. Create a GitHub repository with Pages available (a public repository works on GitHub Free). Upload this project's contents to `main`, preserving the folder structure: `docs/index.html` should be directly inside the repo, not nested inside another project folder.
2. In **Settings → Pages**, choose **Deploy from a branch**, branch **main**, folder **/docs**, and save.
3. Open the site URL shown by GitHub after deployment. To preview first, run `python3 -m http.server 8000 --directory docs` from the project folder and open http://localhost:8000. Use the deployed URL, not localhost, when inviting teammates.

## Run a session

- **Collect:** Click **Create room** and **Copy invite link**. Participants submit a display name, one truth and one lie. Each pair is shuffled once. The host may play or just facilitate. Wait for everyone: only those who submit before voting can play.
- **Vote:** Once at least two people have submitted, the host can start voting. Each player guesses once per *other* teammate and can change the guess until voting closes. Each card shows votes received out of eligible voters, refreshed about every 3.5 seconds. Choices and voter names stay hidden from others during voting.
- **Reveal:** The host ends voting. Everyone in the round sees the correct answers, the count for each statement and the names of those who picked it. A missing guess is not counted. To play again, open the base site URL and create a new room.

**Before your meeting:** try the full round with two different browser profiles (or a regular and a private window). Tabs in the same profile share an identity. Keep the host browser/profile and the room URL: clearing site data loses the host identity. For a large group on the same office network, check Supabase's anonymous sign-in rate limit per IP before the session.

## Privacy and retention

This is an invite-link icebreaker, not a verified-identity ballot. People with the link can join while submissions are open. A new browser profile creates a new identity. Use display names and avoid sensitive statements. Entries persist in Supabase, not the GitHub repo. To remove a round and all its statements/votes, the project owner can run `delete from team_game.rooms where id = '<room UUID>';` in the SQL Editor. The UUID is the `room` value in the invite URL. This does not delete Supabase Auth users.

## Local database test

`tests/round.sql` exercises submissions, host-only transitions, hidden answers, changing votes, named results and late-vote rejection. Run with `psql -f tests/round.sql` **only on a disposable, empty local PostgreSQL instance**, as an administrator: the script creates mock Supabase roles and an auth function. Do not run this test in Supabase.
