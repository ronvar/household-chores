# Household Chores for Apple devices

Open `HouseholdChores.xcodeproj` in Xcode 16 or later. The shared **HouseholdChores** scheme supports iPhone and iPad on iOS/iPadOS 17 or later and Mac on macOS 14 or later. Select a simulator or Mac to try it. For a physical device, set your team in the app target’s Signing & Capabilities settings and select the device in Xcode.

In the app’s settings, enter the HTTPS origin of your deployed Household Chores site. The site needs the current API and database migration. Pick your name to see your available chores. The app can record completions and catch-up work, show recent missed and completed turns, and schedule an optional daily 6 PM device reminder.

The React app also handles trades, history filters, profiles, preferences, household administration, and remote Web Push settings. Those screens have yet to be built in SwiftUI. Remote Apple notifications would require adding APNs support on the server and signing the app with the Push Notifications capability.

## Keeping the clients in sync

`lib/household-contract.ts` describes the board and the actions used by both clients. Run `npm run sync:swift` from the repository root when it changes. Commit the generated Swift file. `npm run check:swift` fails if the generated file is stale. Shared scheduling and accountability rules run on the web server, so both clients get the same open and missed turn decisions.
