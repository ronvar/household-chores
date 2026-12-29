# Household Chores

Maintain the React web app and the SwiftUI client in `apple/` together. Keep assignment generation, completion windows, and recovery rules in the shared server. When changing a shared API field or action, update `lib/household-contract.ts`, run `npm run sync:swift`, and commit the generated Swift changes. Run `npm run check:swift` before opening a pull request.

For a user-facing feature, update both clients when they support that workflow. Record any remaining Apple parity work in `apple/README.md`. Build and test native changes in Xcode when available. The generator shares the API models. Write the SwiftUI screens and device integrations in Swift.
