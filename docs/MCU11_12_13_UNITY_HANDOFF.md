# Unity handoff — MCU-11 / MCU-12 / MCU-13

**Date:** 2026-12-21  
**Audience:** Unity / mobile app  
**Tickets:** MCU-11 Magic trail on the map · MCU-12 Station flow · MCU-13 Magic place  
**Backend branch:** `feature/mcu-11-12-13-v3` @ `87608ab`  
**Admin branch:** `feature/mcu-11-12-13-admin` @ `6410ada`  
**Public site:** `https://mycrebooking.com`  
**API host:** `{API_HOST}` (current live host: `https://seashell-app-s2emo.ondigitalocean.app`)

This document is the app-side contract for the new build. Mockups and ticket text still win for layout. Where the live API and a ticket differ, the difference is called out so the app can be built against what the server actually returns.

---

## 0. Read this first

### Which API the app must call

| Build | API |
|-------|-----|
| Live store app | `/api/v1` only. Behaviour is unchanged. |
| MCU-10 app already in test | `/api/v2` for the Treasure Hunt list, purchase, start, pause. |
| New MCU-11 / 12 / 13 build | `/api/v3` for map, stations, rewards, quests, Crypes, level, magic book. |

Do **not** point the live store app at v3. Do **not** change v1 or v2 player behaviour from the new app.

`/api/v3` is on the feature branch. It is not live until that branch is deployed. After deploy, backend ops run `npm run mcu13-backfill` so old quest groups become `Free` and get positions.

### Auth

Same user JWT as v1 / v2.

```http
Authorization: Bearer <access_token>
Content-Type: application/json
```

`GET /api/v3/adventure/meta`, `POST /api/v3/hunt/get_all` and `POST /api/v3/mission/get_all` use the same origins check as v2. Everything else in this handoff needs the user token.

Guest play is **not** in these tickets. Login concept is a later ticket. Until then the new adventure APIs need a signed-in user.

### Success envelope

```json
{
  "success": true,
  "message": "…",
  "data": {}
}
```

Profile is the exception:

```json
{
  "success": true,
  "message": "User Details Fetched",
  "data": {},
  "stats": {}
}
```

Paid quest group without a valid unlock returns **HTTP 402**:

```json
{
  "success": false,
  "code": "QUEST_GROUP_PAYMENT_REQUIRED",
  "message": "This quest belongs to a paid quest group. Complete the group payment first.",
  "data": {
    "scan_type": "quest_group_payment",
    "needs_purchase": true,
    "quest_group_id": "…",
    "quest_group_name": "…",
    "price_level": "4.99",
    "store_product_id": "com.usquaresolution.mysticalcreatures.treasurehunt499",
    "qr_code": "…",
    "quest_id": "…"
  }
}
```

### Words the player must not see

On the new screens do not show: Hunt / Jagd, Mission, Quest, Quest group, Password, PDF, Claim, technical ids, store product ids.

| Admin / API | App |
|-------------|-----|
| Mission or treasure hunt | Magic trail / Zauberpfad |
| Single quest | Magic place / Zauberort |
| Quest group | Magic place adventure / Zauberort-Abenteuer |
| Mythica | Mycre |
| Reward PDF | Spell page / Zauberseite, stored in the magic book |

All fixed texts are Du-form, German in the German app, English in the English app. Names, questions, answers, descriptions and praise texts come from admin and are shown as entered.

### What is still a later ticket

- Magic book list and PDF viewer. MCU-12 only saves the page and returns it on completion.
- Login concept, guest play, “Save your reward”.
- Receipt verification with Google / Apple. The purchase APIs still store the receipt the app sends and do not reject a fake one.
- Hiding `correct_option` from the app. Detail and unlock responses still include it. Do not render it. For magic trails, trust `correct` on submit. For quests, see §7.

---

## 1. What the new app must do

App order agreed with the client: **MCU-12, then MCU-11, then MCU-13**.

### MCU-11 — map

Applies to missions and treasure hunts on the 2D map and the 3D map.

- One map-choice card for every way into the map. Close goes back. No card if the player is already on a map. No card again during a running magic trail; after a station the player returns to the same map.
- Only the treasure chest stays on the map, labelled Magic Trails / Zauberpfade. It opens the Magic Trails list. The scroll icon is removed.
- With no trail running: one start marker per list item at **station 1**, Mycre inside, name below, lock badge if paid and not unlocked. Tap opens the list at that item. No price and no button on the map.
- While a trail is running: hide start markers. Banner shows name, station x of y, live distance, badge x/y. Stations in `quiz_sort` order. Next open station is larger and glowing. Completed stations show a check. No technical ids.
- Station opens only inside the radius, including on the 2D map. After the arrival card is closed, “Open station” reopens it.
- Location is still requested at app start. The main-menu location alert goes away. If location is denied, the map shows the allow-location card.

### MCU-12 — station to reward

- Arrival card: “Find the Mycre around you” or “Solve the riddle right away”. The card can be closed.
- Answers sit directly under the question. No “Optionen” step.
- Riddle media is JPG / PNG / MP4. Show the whole picture or video, not cropped. Video plays once, then “Watch again” beside or below it. No file means no empty frame.
- If any answer has a picture, use a 2-column tile grid.
- Wrong answer stays on the station. Correct, not last: back to the same map. Last correct station: completion screen. Rewards are credited by the server on that last correct submit. There is no Claim button and the app must not call `claim_hunt` / `claim_mission`.
- Completion shows XP, Crypes, the trail Mycre, and a spell-page card when a reward PDF exists. The card is not tappable. Do not download the PDF and do not open the browser.
- After “Collect reward”, magic trails return to the Magic Trails list and show Completed.

### MCU-13 — magic place

- New quest QR codes are `https://mycrebooking.com/z/<quest-id>`. The in-app scanner also accepts the old id-only codes.
- Phone camera opens the app on `/z/<id>` when the app is installed. If not, the landing page sends the player to the store.
- Single quest: always free. Start screen uses the Mycre picture, never the quest file. Replay is allowed. XP, Crypes and Mycre only the first time.
- Quest group: first scan opens the group start screen. Stations may be played in any order. The last station stays locked until the others are done. Paid unlock lasts 24 hours. After expiry the next scan shows Buy again and progress starts over.
- Password / solution word is checked on the server. Case and surrounding spaces do not matter. The password itself is never sent to the app.
- Password quests: `quest_question` is the praise text and `quest_image` is the find. Show both only after a correct solution.
- Group completion credits group Crypes and adds **only the last station’s Mycre**. Only the group reward PDF is saved. Station PDFs inside a group are not given.
- Treasure Hunt page shows “Your adventure is running” while a group is in progress. Magic trails and magic places do not pause each other.

---

## 2. Store products

Same products as treasure hunts. Use the `store_product_id` returned by the API.

| `price_level` | `store_product_id` |
|---------------|--------------------|
| `Free` | `null` |
| `"1.99"` | `com.usquaresolution.mysticalcreatures.treasurehunt199` |
| `"2.99"` | `com.usquaresolution.mysticalcreatures.treasurehunt299` |
| `"4.99"` | `com.usquaresolution.mysticalcreatures.treasurehunt499` |
| `"6.99"` | `com.usquaresolution.mysticalcreatures.treasurehunt699` |
| `"9.99"` | `com.usquaresolution.mysticalcreatures.treasurehunt999` |

Buy opens the store product directly. After store success, call the purchase API. Never show the product id.

Quest-group unlock is 24 hours from purchase. The old Bronze / Silver / Gold package is ignored by the new app.

The client still needs to confirm which store product type is used for the 24-hour unlock. The backend does not decide consumable vs non-consumable.

---

## 3. Coordinates, order, media

### Coordinates

This API already stores latitude in `coordinates[0]` and longitude in `coordinates[1]`. v3 returns them already split:

- `latitude`
- `longitude`
- `station1_latitude` / `station1_longitude`
- `start_latitude` / `start_longitude`

On the v3 map list, `start_latitude` / `start_longitude` are overwritten with station 1 when station 1 has a location. Use those for the start marker. If they are null, the station has no usable location.

### Station order

Magic-trail stations are sorted by `quiz_sort`. Missing sort values fall back to id order and the response still includes a `quiz_sort` number.

Quest-group stations are sorted by `position`. Missing positions fall back to creation order. After backfill, every grouped quest should have a position.

The next magic-trail station is the first station in that order whose `done` is false. See the `done` note in §5.

### `file_type`

| Value | Meaning |
|-------|---------|
| `"image"` | jpg, jpeg, png, and any other non-video URL |
| `"video"` | mp4, and also mov / webm if an old file still has that extension |
| `null` | no file |

Admin now accepts station and quest files only as JPG, PNG or MP4. Reward files stay PDF. Show media from `quiz_file` or `quest_image` using `file_type`.

---

## 4. Profile, Crypes, level

### `GET /api/v3/user/`

Use this profile in the new app. v1 / v2 profile still compute level from XP only and do not return the Crypes balance the new screens need.

`stats` includes:

| Field | Meaning |
|-------|---------|
| `crypes` | Current Crypes balance |
| `total_xp` | XP from completed adventures |
| `current_xp` | XP inside the current XP level |
| `xp_needed` | XP required to finish the current XP level |
| `level_bonus` | Sum of admin `level_increase` values credited on v3 |
| `current_level` | XP level **plus** `level_bonus` |

XP level still uses `120 + (level - 1) * 20`. `level_increase` does not add XP. It adds to `level_bonus`, and only the v3 profile shows that bonus.

`data.crypes` and `data.current_level` are set to the same values.

Crypes are credited when a v3 reward is awarded: mission, treasure hunt, single quest, each group station, and the group itself when the group completes.

---

## 5. MCU-11 and MCU-12 — magic trails

List, purchase, pause and start rules from MCU-10 still apply. v3 adds map fields, ordered stations, auto rewards, and `file_type`. Full list UI rules stay in `docs/MCU10_V2_TREASURE_HUNT_API.md`. Call the v3 paths below instead of v2.

### 5.1 `POST /api/v3/adventure/map_hunt`

**Body**

```json
{
  "latitude": 52.52,
  "longitude": 13.405,
  "language": "german"
}
```

Returns active hunts and missions in the app language, inside 50 km, whose date window includes today, nearest first. German also includes old items with no language set.

Each item keeps the MCU-10 fields (`type`, `name`, `distance_km`, `list_state`, `badge`, `button`, `image`, `default_image`, `price_level`, `store_product_id`, progress, and so on) and adds:

| Field | Use |
|-------|-----|
| `mythica_ID` | Trail Mycre id for the start marker |
| `creature_name` | Trail Mycre name |
| `station1_latitude` | Start marker |
| `station1_longitude` | Start marker |
| `start_latitude` / `start_longitude` | Same as station 1 when station 1 has a location |

Lock badge: `premium_hunt == true` and `purchased == false`, or `list_state == "premium_locked"`.

`POST /api/v3/hunt/get_all` and `POST /api/v3/mission/get_all` return the same item shape for one type. Prefer `map_hunt` for the list and the map start markers. Those two list calls do not add the German “missing language” fallback.

### 5.2 `GET /api/v3/adventure/meta`

Same idea as v2, and `price_levels` starts with `{ "price_level": "Free", "store_product_id": null }`.

### 5.3 Start / continue

`POST /api/v3/hunt/start/:id`  
`GET /api/v3/hunt/start/:id`  
`POST /api/v3/mission/start/:id`  
`GET /api/v3/mission/start/:id`  
`POST /api/v3/hunt/unlock_hunt` with `{ "qr_code": "…" }`  
`POST /api/v3/hunt/purchase/:id`

Start still pauses any other in-progress hunt or mission and returns `paused` plus `paused_hint`. It does **not** pause a quest group.

Start now also returns the station list, so the map can be drawn from the start response.

**Hunt start `data`**

```json
{
  "hunt_id": "665f0a1b2c3d4e5f67890123",
  "type": "treasure_hunt",
  "user_status": "inprogress",
  "paused": [],
  "paused_hint": null,
  "stations": [
    {
      "station_id": "665f0a1b2c3d4e5f67890124",
      "quiz_sort": 1,
      "title": "Station am Brunnen",
      "quiz_file": "https://…/station1.jpg",
      "file_type": "image",
      "latitude": 52.52,
      "longitude": 13.405,
      "done": false,
      "mythica_ID": 12,
      "creature_name": "Funkel"
    }
  ],
  "stations_total": 3,
  "stations_completed": 0,
  "mythica_ID": 12,
  "creature_name": "Funkel",
  "no_of_xp": 40,
  "no_of_crypes": 10
}
```

Mission start uses `mission_id` and `type: "mission"`. Station `title` is the mission `quiz_title`.

Already claimed hunt or mission: error, cannot start again.

### 5.4 Refresh stations

`GET /api/v3/adventure/stations/treasure_hunt/:id`  
`GET /api/v3/adventure/stations/mission/:id`  
`GET /api/v3/adventure/stations/hunt/:id` is accepted and returned as `treasure_hunt`.

```json
{
  "type": "treasure_hunt",
  "id": "665f0a1b2c3d4e5f67890123",
  "stations": [],
  "stations_total": 3,
  "stations_completed": 1
}
```

Call this after returning to the map if the start payload may be stale.

Station Mycre (`mythica_ID`, `creature_name`) is display-only. Only the trail Mycre is collected, and only when the trail is completed with every answer correct.

### 5.5 Question payload

`GET /api/v3/hunt/detail/:id`  
`GET /api/v3/mission/detail/:id`

`data.quizzes` is in `quiz_sort` order. Each quiz includes the stored station fields, `file_type`, populated `mythica` (`creature_id`, `creature_name`, `creature_model`), and `options`:

```json
{
  "_id": "…",
  "answer": "Links",
  "correct_option": true
}
```

Hunt station question text is `treasure_hunt_title`. Mission station question text is `quiz_title`. `quiz_file` is the riddle picture or video.

`data` also has `name`, `no_of_xp`, `no_of_crypes`, `reward_file`, trail `mythica_ID`, `creature_name`, and `stations`.

Do not show `correct_option`. The submit response tells the app whether the answer was correct.

### 5.6 Submit an answer

`POST /api/v3/hunt/submit/:id`

```json
{
  "treasure_hunt_quiz_id": "…",
  "treasure_hunt_quiz_option_id": "…"
}
```

`station_id` and `option_id` are accepted as aliases.

`POST /api/v3/mission/submit/:id`

```json
{
  "mission_quiz_id": "…",
  "mission_quiz_option_id": "…"
}
```

Rules:

- The player must have started the trail.
- Stations must be answered in `quiz_sort` order. Skipping ahead returns `"Complete the previous station first"`.
- A wrong answer is stored. `correct` is `false`. The player may submit that same station again. Show “Not quite – try again!” and do not leave the station.
- `done` means “this station has an answer stored”. A wrong answer also sets `done: true`. For the map check badge and “next station”, treat a station as completed only after a submit whose `correct` is `true`. If the player leaves and comes back, reload detail and compare the stored answer with the option, or ask the station again until `correct` is true. Do not use `stations_completed` alone as the success count, because that count is answered stations.
- When every station has an answer and every answer is correct, the server credits rewards immediately and sets the trail to `claimed`.
- When every station has an answer and at least one is wrong, the server sets `completed` and credits nothing. The player can start again and correct the answers. Rewards are given only once, on the successful finish.

**Submit `data` while the trail is still open**

```json
{
  "correct": true,
  "stations": [],
  "stations_total": 3,
  "stations_completed": 1,
  "completed": false,
  "rewarded": false,
  "rewards": null,
  "magic_book": null
}
```

**Last station, all correct**

```json
{
  "correct": true,
  "completed": true,
  "rewarded": true,
  "all_correct": true,
  "rewards": {
    "xp": 40,
    "crypes": 10,
    "level_increase": 1,
    "mythica_awarded": true,
    "mythica_distinguisher": "Ab12Cd",
    "crypes_balance": 25,
    "transaction_id": "…"
  },
  "magic_book": {
    "title": "Die goldene Seite",
    "file_url": "https://…/reward.pdf",
    "preview_url": "https://…/preview.jpg",
    "source_type": "treasure_hunt",
    "source_id": "…"
  }
}
```

`source_type` is `treasure_hunt` or `mission`.

**All stations answered, not all correct**

```json
{
  "completed": true,
  "rewarded": false,
  "all_correct": false,
  "rewards": null,
  "magic_book": null
}
```

Show the completion screen only when `rewarded` is true. Then “Collect reward” only navigates. The credit has already happened.

If `magic_book` is null, hide the spell-page card. `preview_url` can also be null when admin saved a PDF and no preview image. Show the title and the line “Now in your magic book” even without a preview. Title falls back to the adventure name when admin left the reward title empty.

Mission and treasure hunt `level_increase` is applied once, when the last station is correct. Refresh `GET /api/v3/user/` after completion if the HUD shows level or Crypes.

There is no v3 claim endpoint. Do not call the old claim APIs from the new completion screen.

### 5.7 Magic trail flow

```
Start / Continue
  → POST start
  → map choice, unless already on a map
  → map: stations in quiz_sort order, banner on the next open station
  → player enters radius
  → arrival card
  → AR or plain riddle
  → POST submit
       wrong → stay, try again
       correct, not last → same map, next station
       last and rewarded → completion screen
  → Collect reward → Magic Trails list, badge Completed
```

---

## 6. Magic book

The book screens are a later ticket. The new completion screen still needs the saved page.

### `GET /api/v3/user/magic_book`

```json
{
  "pages": [
    {
      "id": "…",
      "title": "Die goldene Seite",
      "file_url": "https://…/reward.pdf",
      "preview_url": "https://…/preview.jpg",
      "source_type": "quest",
      "source_id": "…",
      "created_at": "2026-12-21T10:00:00.000Z"
    }
  ]
}
```

Newest first. `source_type` is `mission`, `treasure_hunt`, `quest`, or `quest_group`. A page is saved only when that adventure has a `reward_file`. The same adventure updates the same page instead of adding a second one.

For MCU-12 the app only needs to show the card from the completion payload. Opening the PDF inside the book comes later.

---

## 7. MCU-13 — magic places

### 7.1 QR values the scanner must accept

Send the raw scan string as `qr_code`. The server accepts:

| Scan | Result |
|------|--------|
| `https://mycrebooking.com/z/665f0a1b2c3d4e5f67890123` | That quest |
| `665f0a1b2c3d4e5f67890123` | Quest with that id, or a legacy code with the same value |
| Old quest `qr_code` | That quest |
| Quest-group `qr_code` (old payment / group code) | That group |
| JSON containing `qr_code` | Unwrapped, then parsed as above |

`url` or `scan` may be sent instead of `qr_code`.

Group QR codes printed by admin are still the legacy group code, not `/z/<group-id>`. Quest QR codes printed after the admin change are `/z/<quest-id>`. The old random quest code stays stored, so old printed quest codes still scan.

A `/z/` URL always means a **quest**, including a quest that belongs to a group. It does not open the group by itself. After a grouped quest scan, load the group.

### 7.2 Deep links

Public URL: `https://mycrebooking.com/z/<quest-id>`

| Situation | What happens |
|-----------|----------------|
| App installed, association files valid | OS opens the app with that URL. App reads the quest id and calls scan. |
| App not installed | Landing page shows name, image, price, station count, and Get the app. |
| Android store link | Play URL plus `referrer=quest_id%3D<quest-id>` |
| After install | Open that quest. If the deferred link is missing, the landing tip says to open the app, tap Magic Place, and scan again. |

Unity owns the deep link and the deferred deep link. The offer should say whether this is built in-house or with a service.

Well-known files are published on the website and on the API host:

- `https://mycrebooking.com/.well-known/assetlinks.json`
- `https://mycrebooking.com/.well-known/apple-app-site-association`

They currently contain placeholders:

- Android package `com.usquaresolutions.mysticalcreatures`, with both release SHA-256 fingerprints
- Apple app id `AS6W66D5G6.com.usquaresolutions.mysticalcreatures`
- iOS store URL `https://apps.apple.com/app/id6717614238`

App Links and Universal Links will not open the app until the client sends the real SHA-256 fingerprints, Apple Team ID, bundle id, and store URLs, and those values are deployed. Until then the in-app scanner still works.

Associated path: `/z/*` on `mycrebooking.com`.

Landing language is German when the browser language starts with `de`, otherwise English. The landing page is not a Unity screen.

### 7.3 `POST /api/v3/quest/scan`

```json
{ "qr_code": "https://mycrebooking.com/z/665f0a1b2c3d4e5f67890123" }
```

**Group code**

```json
{
  "scan_type": "quest_group",
  "needs_purchase": true,
  "already_purchased": false,
  "quest_group_id": "…",
  "quest_group_name": "Möhrchenmission",
  "image": "https://…/group.jpg",
  "description": "…",
  "price_level": "4.99",
  "store_product_id": "com.usquaresolution.mysticalcreatures.treasurehunt499",
  "qr_code": "GROUPCODE",
  "expires_at": null,
  "hours_left": null,
  "stations": [],
  "stations_total": 6,
  "stations_completed": 0
}
```

**Quest code**

```json
{
  "scan_type": "grouped_quest",
  "needs_purchase": false,
  "quest_id": "…",
  "quest_group_id": "…",
  "has_password": true,
  "already_unlocked": false,
  "user_quest_status": null,
  "qr_url": "https://mycrebooking.com/z/…",
  "title": "Station 1",
  "description": "",
  "picture": "https://…/find.jpg",
  "file_type": "image",
  "mythica_ID": 12,
  "creature_name": "Funkel"
}
```

`scan_type` is `quest` when the quest has no group.

The scan response never includes `quest_password`.

`picture` is the quest file. Do not put it on the single-quest start screen. For a password quest it is the find and stays hidden until the solution is correct. For an answer quest it is the riddle media and belongs on the question card.

Scan does not currently return the Mycre picture. Single-quest start needs the Mycre, not the quest file. `POST /api/v3/quest/unlock` returns `mythica_ID` and `creature_name`. The creature image used elsewhere in the app is `creature_model`. Unlock does not include `creature_model`. If the start screen must show the Mycre before play, use the same creature lookup the collection already uses, keyed by the id from unlock, or keep the player on the start screen only after unlock. Do not use `picture` as the start image.

Paid group, no valid unlock: scan of a station in that group returns HTTP 402 with `needs_purchase`.

Last station scanned too early: `"Complete the other stations before the last station"`. Build the ticket text from the group stations: missing numbers are the positions of stations before the last one whose `done` is false.

`user_quest_status` is `unlocked`, `completed`, `claimed`, or null. A station already `completed` or `claimed` is done. Scanning it again should show the Correct screen and must not present rewards as newly earned.

### 7.4 Password

`POST /api/v3/quest/check_password`

```json
{
  "quest_id": "665f0a1b2c3d4e5f67890123",
  "quest_password": " stroh "
}
```

`qr_code` or `scan` can identify the quest. `password` is accepted as an alias of `quest_password`.

Match is trim + case-insensitive. `"Stroh"`, `"STROH"` and `" stroh "` all match.

Success: `{ "quest_id": "…", "has_password": true, "matched": true }`  
Wrong: HTTP 400 and `"Incorrect password"`. Keep the typed word in the field and show the station-ticket wrong text.

The app never receives the stored password.

### 7.5 Unlock / open the riddle

`POST /api/v3/quest/unlock`

```json
{
  "quest_id": "665f0a1b2c3d4e5f67890123",
  "quest_password": "Stroh"
}
```

Password is required when the quest has one. Unlock also checks group payment and the last-station lock. It creates the player’s quest record if needed.

`data.quest`:

| Field | Use |
|-------|-----|
| `quest_title` | Station title |
| `quest_question` | Answer quest: the question. Password quest: the praise text, hide until correct. |
| `quest_image` | Answer quest: riddle media. Password quest: the find, hide until correct. |
| `file_type` | `image` or `video` |
| `description` | Start screen / landing, optional |
| `position` | Station number inside the group |
| `no_of_xp`, `no_of_crypes` | Rewards |
| `mythica_ID`, `creature_name` | Mycre shown at the station |
| `has_mystic` | Whether this quest has a Mycre |
| `has_password` | Show the solution field instead of answers |
| `reward_file` | Single quest only. Always `null` inside a group. |
| `qr_url` | Canonical link |
| `quest_type` | Existing `simple` / `image` / `video` |

`data.data` is the answer list. Each item has `answer`, `answer_image`, and `correct_option`. If the quest has a password, this list may be empty. Use the solution field.

Do not show `correct_option`. The current complete API does **not** re-check the chosen answer. Check the answer on the app before calling complete, the same way the current quest flow already does. Hunt and mission submits are checked on the server. Quest complete is not.

For a password quest, call `check_password` and only continue when `matched` is true. Unlock also checks the password when one is sent.

### 7.6 Complete a station

`POST /api/v3/quest/complete/:questId`

```json
{ "user_answer": "…" }
```

The player must have unlocked the quest first. Otherwise: `"Please add quest to user first"`.

The server marks the station done and, on the first completion, credits that quest’s XP and Crypes. `level_increase` is credited for a single quest, and for a group only when the group completes. Group stations do not add level.

Mycre rules:

- Single quest: the quest Mycre is awarded when `has_mystic` is true.
- Inside a group: station Mycre is awarded only when this quest is the **last** station in position order. Earlier station Mycres are display-only.

Magic book:

- Single quest: saved when the quest has a reward PDF.
- Quest inside a group: station PDF is not saved. The group PDF is saved when the group completes.

**Station complete `data`**

```json
{
  "already_completed": false,
  "rewards_awarded": true,
  "has_mystic": true,
  "rewards": {
    "xp": 10,
    "crypes": 2,
    "level_increase": 0,
    "mythica_awarded": false,
    "mythica_distinguisher": null,
    "crypes_balance": 12,
    "transaction_id": "…"
  },
  "magic_book": null,
  "group": {
    "quest_group_id": "…",
    "stations_completed": 2,
    "stations_total": 6,
    "group_completed": false,
    "group_rewards": null,
    "magic_book": null,
    "stations": []
  }
}
```

`group` is null for a single quest.

If the station was already done, `already_completed` is true, `rewards_awarded` is false, and `rewards` is null. Show the Correct screen without a second reward.

When the last missing station is completed, `group.group_completed` is true and the server also awards the group:

```json
{
  "group_completed": true,
  "group_rewards": {
    "xp": 0,
    "crypes": 20,
    "level_increase": 1,
    "mythica_awarded": false,
    "crypes_balance": 32,
    "transaction_id": "…"
  },
  "magic_book": {
    "title": "Möhrchenmission",
    "file_url": "https://…/group.pdf",
    "preview_url": "https://…/group-preview.jpg",
    "source_type": "quest_group",
    "source_id": "…"
  }
}
```

Quest groups have Crypes and `level_increase`. They do not have an XP field, so `group_rewards.xp` is `0`. The completion line “XP collected in this adventure” should add the station `rewards.xp` values from this run. Station XP was already credited when each station was completed. The group completion call credits the group Crypes.

On group completion, `magic_book` at the top level is the group page. Show that spell-page card. Do not show station PDFs.

Replay of a single quest: the player can scan and play again. Complete returns `already_completed` or `rewards_awarded: false` after the first credit. Do not add XP, Crypes or the Mycre again.

### 7.7 Group detail and start

`GET /api/v3/quest/group/:id`  
`POST /api/v3/quest/group/:id/start`

Start marks the group in progress and then returns the same payload as GET. GET does not require a purchase; it reports `needs_purchase`. Start returns HTTP 402 when the group is paid and locked.

```json
{
  "quest_group_id": "…",
  "quest_group_name": "Möhrchenmission",
  "image": "https://…/group.jpg",
  "description": "…",
  "price_level": "4.99",
  "store_product_id": "com.usquaresolution.mysticalcreatures.treasurehunt499",
  "no_of_crypes": 20,
  "needs_purchase": false,
  "expires_at": "2026-12-22T10:00:00.000Z",
  "hours_left": 24,
  "stations_total": 6,
  "stations_completed": 1,
  "last_locked": true,
  "stations": [
    {
      "id": "…",
      "position": 1,
      "title": "Station 1",
      "description": "",
      "picture": "https://…/find.jpg",
      "file_type": "image",
      "has_password": true,
      "no_of_xp": 10,
      "no_of_crypes": 2,
      "mythica_ID": 12,
      "creature_name": "Funkel",
      "mythica_model": "https://…/mycre",
      "qr_code": "LEGACY",
      "qr_url": "https://mycrebooking.com/z/…",
      "done": false
    }
  ]
}
```

Use this payload for the group start screen: image, name, price or Free, station count, description, group Crypes, and the last station’s Mycre (`stations[last].creature_name` / `mythica_model`).

`GET` group does not return `reward_file`, `reward_title` or `reward_preview`. The start screen can show the spell-page row only after a later API addition, or the app can omit that row on the start screen and still show the spell-page card on completion from `magic_book`. Completion is the place the ticket requires the card.

`last_locked` is true when there is more than one station and any station except the last is not done.

`hours_left` is null for a free group or when there is no active unlock. It is `0` after expiry. Otherwise it is whole hours, minimum 1 while time remains.

Progress row:

- done + picture: show `picture`
- done + video: show the default video image, not a frame from the video
- done + no picture: gold check
- current station: coral ring and number
- other open stations: dashed circle and number
- last station, while `last_locked`: small lock

### 7.8 Purchase a group

`POST /api/v3/quest/purchase_group`

```json
{
  "quest_group_id": "…",
  "store_product_id": "com.usquaresolution.mysticalcreatures.treasurehunt499",
  "purchase_token": "…",
  "receipt": "…",
  "apple_transaction_id": "…"
}
```

`POST /api/v3/quest/purchase_group/:id` also works. `qr_code` can identify the group instead of the id.

If the group is Free, the API returns success with `needs_purchase: false` and does not create a payment.

If `store_product_id` is sent and does not match the group price level, the API returns an error.

A still-valid purchase returns `already_purchased: true` and the existing `expires_at`.

A new purchase unlocks every station for 24 hours and starts group progress.

After 24 hours, the next access check clears station progress and the group must be bought again. Rewards already written for a station are not granted a second time, because the first completion already created the reward record.

Send the real store receipt. Server-side store verification is still outstanding, so the app must not treat a local store failure as success.

### 7.9 Continue card

`GET /api/v3/adventure/active_group`

Returns the in-progress group played most recently. Skips inactive groups, paid groups whose unlock expired, and groups whose stations are all done.

```json
{
  "active_group": {
    "quest_group_id": "…",
    "name": "Möhrchenmission",
    "image": "https://…/group.jpg",
    "description": "…",
    "price_level": "4.99",
    "store_product_id": "com.usquaresolution.mysticalcreatures.treasurehunt499",
    "stations_completed": 2,
    "stations_total": 6,
    "hours_left": 18,
    "expires_at": "2026-12-22T10:00:00.000Z",
    "last_played_at": "2026-12-21T16:00:00.000Z"
  }
}
```

No running group: `{ "active_group": null }`. Hide the card.

Continue opens the scanner. It does not start a magic trail.

### 7.10 Magic place flows

**Single quest**

```
Scan / deep link
  → POST /quest/scan          scan_type = quest
  → start screen: Mycre, title, Free, description, XP, Crypes
  → Find the Mycre / Solve the riddle
  → POST /quest/unlock
  → password? solution field → POST /quest/check_password
    answers? question card
  → correct
  → POST /quest/complete/:id
  → completion: "You completed the magic place „[name]“."
     password quest also shows find + praise text
     spell page if magic_book is present
  → Collect reward → Treasure Hunt page
```

**Group**

```
Scan group code or first station
  → if station scan, GET /quest/group/:id
  → start screen
       Free → Let's go → POST /quest/group/:id/start → arrival card
       Paid → Buy → store → POST /quest/purchase_group
            → Unlocked → Start station x → arrival card
  → play stations in any order
  → last station blocked while last_locked
  → each correct station: POST /quest/complete/:id
       not last → Correct, station Crypes, Scan next station
       last → group completion screen
  → Collect reward → Treasure Hunt page
```

A later scan of another station in a group that is already running goes to that station, after the payment and last-station checks. The start screen is for the first scan of a group the player has not started.

Camera permission is requested the first time the scanner opens, not at app launch.

---

## 8. Suggested call order

### Magic trail

1. `POST /api/v3/adventure/map_hunt`
2. Buy if needed: store, then `POST /api/v3/hunt/purchase/:id`
3. `POST /api/v3/hunt/start/:id` or `POST /api/v3/mission/start/:id`
4. `GET /api/v3/hunt/detail/:id` or `GET /api/v3/mission/detail/:id` when the station opens
5. `POST …/submit/:id` for each answer
6. On `rewarded: true`, show completion from `rewards` and `magic_book`
7. `GET /api/v3/user/` to refresh Crypes and level

### Magic place

1. `GET /api/v3/adventure/active_group` when the Treasure Hunt page opens
2. Scan → `POST /api/v3/quest/scan`
3. Group → `GET /api/v3/quest/group/:id`
4. Paid and locked → store → `POST /api/v3/quest/purchase_group`
5. `POST /api/v3/quest/group/:id/start` when play begins
6. `POST /api/v3/quest/unlock`
7. Password → `POST /api/v3/quest/check_password`
8. Correct → `POST /api/v3/quest/complete/:id`
9. Refresh profile

---

## 9. Texts the app owns

Backend messages are English and are for logs / fallback. Player-facing copy comes from the tickets.

### MCU-11

| Element | Deutsch | English |
|---------|---------|---------|
| Map choice | Welche Karte möchtest du öffnen? | Which map do you want to open? |
| 3D | 3D-Karte | 3D map |
| 3D explanation | Live an deinem Standort – ideal unterwegs und für Zauberpfade | Live at your location – best on the go and for magic trails |
| 2D | 2D-Karte | 2D map |
| 2D explanation | Überblick über die Umgebung – verschiebe die Karte frei | Overview of the area – move the map freely |
| Map icon | Zauberpfade | Magic Trails |
| Banner | [Name] · Station [x] von [y] · noch [z] m | [name] · Station [x] of [y] · [z] m to go |
| After a station | Station [x] geschafft! Weiter zu Station [y] | Station [x] done! On to station [y] |
| Open station | Station öffnen | Open station |
| No location | Erlaube den Standortzugriff, um die Karte zu nutzen. | Allow location access to use the map. |
| Allow location | Standort freigeben | Allow location |
| iOS location | Damit wir dir Zauberpfade und Entdeckerpunkte in deiner Nähe zeigen können, brauchen wir deinen Standort. | We need your location to show you magic trails and discovery spots near you. |

### MCU-12

| Element | Deutsch | English |
|---------|---------|---------|
| Arrival | Du hast Station [x] von [y] erreicht! Löse das Rätsel. | You've reached station [x] of [y]! Solve the riddle. |
| AR | Mycre in deiner Umgebung finden | Find the Mycre around you |
| No AR | Direkt rätseln | Solve the riddle right away |
| Wrong | Leider falsch – versuch's nochmal! | Not quite – try again! |
| Try again | Nochmal versuchen | Try again |
| Station done | Richtig! Station [x] von [y] geschafft. | Correct! Station [x] of [y] done. |
| Next | Weiter zur nächsten Station | Continue to next station |
| Completed | Geschafft! | Well done! |
| Completed line | Du hast das Abenteuer „[Name]“ geschafft. | You completed the adventure „[name]“. |
| Mycre | Du hast das Mycre [Name] gesammelt! | You collected the Mycre [name]! |
| Rewards | [x] XP · [y] Crypes | [x] XP · [y] Crypes |
| Spell page | Zauberseite | Spell page |
| Spell page line | Liegt jetzt in deinem Zauberbuch | Now in your magic book |
| Collect | Belohnung einsammeln | Collect reward |
| Watch again | Nochmal ansehen | Watch again |
| List status | Abgeschlossen | Completed |

### MCU-13

| Element | Deutsch | English |
|---------|---------|---------|
| Continue overline | Dein Abenteuer läuft | Your adventure is running |
| Continue progress | [x] von [y] Stationen | [x] of [y] stations |
| Time left | noch [h] Std. | [h] h left |
| Continue | Weiterspielen | Continue |
| Buy | Kaufen | Buy |
| Under Buy | Nach dem Kauf 24 Stunden freigeschaltet – für alle Stationen. | Unlocked for 24 hours after buying – for all stations. |
| Free group | Los geht's | Let's go |
| Unlocked | Freigeschaltet! | Unlocked! |
| Start station | Station [x] starten | Start station [x] |
| Progress | [x] von [y] Stationen geschafft | [x] of [y] stations done |
| Solution hint | Groß- oder Kleinschreibung ist egal. | Upper or lower case doesn't matter. |
| Check | Prüfen | Check |
| Scan next | Nächste Station scannen | Scan next station |
| Last locked | Dir fehlen noch diese Stationen: [Nummern] | You still need these stations: [numbers] |
| Single completed | Du hast den Zauberort „[Name]“ geschafft. | You completed the magic place „[name]“. |
| iOS camera | Damit du die QR-Codes an den Stationen scannen kannst, braucht MyCre die Kamera. Es werden keine Fotos gespeichert. | MyCre needs the camera so you can scan the QR codes at the stations. No photos are saved. |
| Open settings | Einstellungen öffnen | Open settings |

---

## 10. Endpoint index

All paths are under `{API_HOST}`.

| Method | Path | Auth | Ticket |
|--------|------|------|--------|
| GET | `/api/v3/adventure/meta` | origins | MCU-10 / 13 prices |
| POST | `/api/v3/adventure/map_hunt` | user | MCU-11 |
| GET | `/api/v3/adventure/stations/:type/:id` | user | MCU-11 |
| GET | `/api/v3/adventure/active_group` | user | MCU-13 |
| POST | `/api/v3/hunt/get_all` | origins | MCU-11 |
| POST | `/api/v3/mission/get_all` | origins | MCU-11 |
| POST/GET | `/api/v3/hunt/start/:id` | user | MCU-11 |
| POST/GET | `/api/v3/mission/start/:id` | user | MCU-11 |
| POST | `/api/v3/hunt/unlock_hunt` | user | MCU-10 |
| POST/GET | `/api/v3/hunt/purchase/:id` | user | MCU-10 |
| GET | `/api/v3/hunt/detail/:id` | user | MCU-12 |
| GET | `/api/v3/mission/detail/:id` | user | MCU-12 |
| POST | `/api/v3/hunt/submit/:id` | user | MCU-12 |
| POST | `/api/v3/mission/submit/:id` | user | MCU-12 |
| GET | `/api/v3/user/` | user | MCU-12 |
| GET | `/api/v3/user/magic_book` | user | MCU-12 |
| POST | `/api/v3/quest/scan` | user | MCU-13 |
| POST | `/api/v3/quest/check_password` | user | MCU-13 |
| POST | `/api/v3/quest/unlock` | user | MCU-13 |
| POST | `/api/v3/quest/complete/:id` | user | MCU-13 |
| GET | `/api/v3/quest/group/:id` | user | MCU-13 |
| POST | `/api/v3/quest/group/:id/start` | user | MCU-13 |
| POST | `/api/v3/quest/purchase_group` | user | MCU-13 |
| POST | `/api/v3/quest/purchase_group/:id` | user | MCU-13 |

Public, no app token:

| Method | Path |
|--------|------|
| GET | `/z/:id` |
| GET | `/public/quest-landing/:id` |
| GET | `/.well-known/assetlinks.json` |
| GET | `/.well-known/apple-app-site-association` |

The website serves the same `/z/:id` landing and the same well-known paths.

---

## 11. QA checklist for the Unity build

- [ ] Live store build still calls only `/api/v1`
- [ ] New build calls `/api/v3` for these tickets
- [ ] Map start markers use station 1 and the trail Mycre; paid locked trails show a lock
- [ ] Running trail shows stations in admin order, banner, next-station glow, no technical ids
- [ ] 2D station opens only inside the radius
- [ ] Arrival card offers AR and no-AR; single quests can be solved without AR
- [ ] Picture and MP4 show whole; no empty media frame; answer pictures use the tile grid
- [ ] Wrong magic-trail answer does not advance and does not show completion
- [ ] Last correct magic-trail station credits XP, Crypes, level bonus and the trail Mycre with no Claim button
- [ ] Completion spell-page card appears only when `magic_book` is returned; no PDF download popup
- [ ] Profile Crypes and level come from `GET /api/v3/user/`
- [ ] Scanner accepts `/z/<id>`, raw id, and old codes
- [ ] Password ignores case and outer spaces; password is never displayed from the API
- [ ] Password praise text and find appear only after a correct solution
- [ ] Group stations can be done in any order; last station stays locked
- [ ] Paid group unlock lasts 24 hours; continue card shows progress and hours left
- [ ] Group completion adds only the last Mycre and only the group spell page
- [ ] Single quest replay does not credit rewards twice
- [ ] Magic trail pause does not pause a running magic place, and the reverse is also true
- [ ] Deep link opens the scanned quest once real association ids are deployed

---

## 12. Backend notes for the app team

- Deploy `feature/mcu-11-12-13-v3` before testing against the live host.
- After deploy, run `npm run mcu13-backfill`.
- Admin must set quest positions, group image, price, reward title and preview for new content. Old groups stay Free until a price is chosen.
- Station pictures should be at least 1200 px wide. Group images at least 1200 × 630.
- v1 claim still exists for the old app. The new app must not use it.
- Known gaps to plan around: placeholder deep-link ids, no store receipt verification, `correct_option` still present in question payloads, quest complete does not re-check the answer, group GET does not return the reward PDF fields, scan does not return the Mycre image.
