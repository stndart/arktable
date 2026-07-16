# Arktable

Arktable - is a characters grid for a guessing game.
It has not much users - two, currently.
Each user has it's own characters table. He can mark them - how much are they upgraded: E0 (default), E2, M3, M6, M9 (peak).
The guessing game sometimes happens - another person guesses what upgrade was made by the target user. To do that, he views the table, and asks (isn't it the "Char 0"?). The actual guessing process happens aloud, so the table is just to mark the previously guessed upgrades.

## Filters

The table also has some qol features to help both host and the guesser - it allows to filter the characters by upgrade level, by their class and rarity. Some additional filters are asking for it, for example, "does the character have horns?", but they need manual markup, so they are omitted for now.

## Skins and admin panel

Some characters have more than one skin available. The admin keeps the database up to date, adding all the skins and marking classes/rarity of new characters. For that, he needs qol admin panel with crud functionality and images upload.

## Some details

Each character card is 258x258 png.

## Required specs for the site

- Users tables are saved in the database. They should be able to load that table by just logging in.
- Anonymous (not logged in) users should be able to view the table (by a share link or so).
- Requirements for security are as low as they could ever be. Only admin panel must be hidden by an obscure path, but otherwise the permission checks are absent.
- The table must be _very_ simple to deploy. 1 minute of human time to set it up.
- The instances of table should sync to some snapshots database regardless. The aim is to have instances spawn like mushrooms with almost no data lost. Backing up and restoring users tables and static character cards once per day is fine.
- The backup server must be hidden from table users.
- The site should look fine on both desktop and on mobiles.

## Some proposals on how to organize things

- The server has small scale db that keeps track of whatever users table change.
- It reaches backup server by login:password (hardcoded per instance) once a day, then writes if it's contents are newer, or reads and copies otherwise.
- backup server is hardcoded as an IP, but the requests should include a domain name. Treat it as "we've lost our dns record, but the server still runs nginx on the old configuration, serving by server_name to the actual backend".
- When installing, it should run on bare 22.04 ubuntu with minimal additional packages.
- When installing, some things should be configured and are editable after: backend server ip, local path (some-domain.com/"local path"), net port.
- Repo offers an install script that has multiple behaviours
    - simplest setup: pure http, only installs the packages to serve files and sync db to the backend. Asks for the port to run on and backend ip+name.
    - nignx bundle: asks the domain name, the cert files location and backend ip+name. Installs nginx and edits the .conf files to have everything running by the end of the install script. Db is synced as well.
    - nginx-certbot-bundle: the same, but it installs certbot and acquires certs on it's own.
    - nginx-integration: if nginx and certs are installed, locates nginx files and carefully edits .confs to include itself, then reloads nginx.
    - nginx-certbot-integration: corner case, when nginx is installed, but certs are not - and installs certbot as well.