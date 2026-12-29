import SwiftUI
import UserNotifications

@main
struct HouseholdChoresApp: App {
    var body: some Scene {
        WindowGroup {
            HouseholdView()
        }
    }
}

struct HouseholdView: View {
    @AppStorage("household.site") private var site = ""
    @AppStorage("household.person") private var personID = 0
    @State private var board: HouseholdBoard?
    @State private var setup = false
    @State private var siteDraft = ""
    @State private var error: String?
    @State private var loading = false
    @State private var loadID = UUID()
    @State private var settingsError: String?
    @State private var saving = false
    @State private var confirmation: PendingChange?
    @State private var localReminderOn = false
    @Environment(\.scenePhase) private var scenePhase

    private var api: HouseholdAPI? {
        guard let url = URL(string: site), url.scheme == "https", url.host != nil else { return nil }
        return HouseholdAPI(baseURL: url)
    }

    var body: some View {
        NavigationStack {
            Group {
                if let board {
                    boardList(board)
                } else if loading {
                    ProgressView("Loading chores…")
                } else {
                    ContentUnavailableView {
                        Label(site.isEmpty ? "Connect your household" : "Board unavailable", systemImage: "house")
                    } description: {
                        Text(site.isEmpty ? "Enter the HTTPS address of your Household Chores site." : "Check the site address or try loading it again.")
                    } actions: {
                        Button("Site settings", action: openSetup)
                        if !site.isEmpty { Button("Try again") { Task { await load() } } }
                    }
                }
            }
            .navigationTitle("Household Chores")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button(action: openSetup) {
                        Label("Settings", systemImage: "gearshape")
                    }
                    .disabled(saving)
                }
            }
            .sheet(isPresented: $setup) { settings }
            .alert("Household Chores", isPresented: Binding(
                get: { error != nil },
                set: { if !$0 { error = nil } }
            )) {
                Button("OK", role: .cancel) { error = nil }
            } message: { Text(error ?? "") }
            .confirmationDialog("Confirm chore", isPresented: Binding(
                get: { confirmation != nil },
                set: { if !$0 { confirmation = nil } }
            ), titleVisibility: .visible, presenting: confirmation) { change in
                Button(change.label) { Task { await save(change) } }
            } message: { change in
                Text(change.assignment.titleSnapshot)
            }
        }
        .task(id: site) { await load() }
        .task(id: scenePhase) {
            if scenePhase == .active {
                await load()
                await refreshLocalReminder()
            }
        }
    }

    private func boardList(_ board: HouseholdBoard) -> some View {
        let people = board.people.filter { $0.active != 0 }
        let ready = board.assignments.filter { $0.personId == personID && $0.status == .available }
            .sorted { ($0.dueDate, $0.titleSnapshot) < ($1.dueDate, $1.titleSnapshot) }
        let missed = board.assignments.filter { $0.status == .missed && ($0.dueDate >= board.weekStart || $0.canCover) }
            .sorted { $0.dueDate > $1.dueDate }
        let recent = board.assignments.filter {
            $0.personId == personID && $0.status == .completed && $0.scheduledDate >= board.weekStart
        }
        return List {
            Picker("My name", selection: $personID) {
                Text("Choose your name").tag(0)
                ForEach(people) { person in Text(person.name).tag(person.id) }
            }
            .disabled(saving)
            Section("My chores today") {
                if ready.isEmpty {
                    Text(personID == 0 ? "Choose your name to see what’s ready." : "You’re all caught up for today.")
                        .foregroundStyle(.secondary)
                }
                ForEach(ready) { assignment in
                    row(assignment, detail: "Due \(assignment.dueDate)", action: .complete)
                }
            }
            if !missed.isEmpty {
                Section("Recent missed turns") {
                    ForEach(missed) { assignment in
                        let helper = people.first { $0.id == assignment.recoveredByPersonId }?.name
                        let detail = "\(assignment.personName) · Due \(assignment.dueDate)"
                        row(assignment, detail: helper.map { "\(detail) · Covered by \($0)" } ?? detail,
                            action: assignment.canCover && personID > 0 ? .coverMissed : nil)
                    }
                }
            }
            if !recent.isEmpty {
                Section("My completions this week") {
                    ForEach(recent) { assignment in
                        row(assignment, detail: assignment.recoveryOfAssignmentId == nil ? "Completed" : "Catch-up completed", action: .undo)
                    }
                }
            }
        }
        .refreshable { await load() }
    }

    private func row(_ assignment: Assignment, detail: String, action: AssignmentMutation.Action?) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(assignment.titleSnapshot)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer()
            if let action {
                let change = PendingChange(assignment: assignment, action: action, actor: personID)
                Button(change.label) { confirmation = change }
                    .buttonStyle(.bordered)
                    .disabled(saving)
            }
        }
    }

    private var settings: some View {
        NavigationStack {
            Form {
                Section("Household site") {
                    TextField("https://your-household.example", text: $siteDraft)
                        .autocorrectionDisabled()
                    Button("Save site", action: connect)
                    if let settingsError { Text(settingsError).foregroundStyle(.red) }
                }
                Section("Daily check-in") {
                    Button(localReminderOn ? "Turn off 6 PM reminder" : "Remind me daily at 6 PM") {
                        Task { await toggleLocalReminder() }
                    }
                    Text("A daily reminder to check your chores, using this device’s local time.")
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Settings")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Close") { setup = false } } }
        }
        .frame(minWidth: 320, minHeight: 340)
    }

    private func openSetup() {
        siteDraft = site
        settingsError = nil
        setup = true
    }

    private func connect() {
        let value = siteDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: value), components.scheme == "https",
              components.host != nil, components.user == nil, components.password == nil,
              components.query == nil, components.fragment == nil,
              components.path.isEmpty || components.path == "/" else {
            settingsError = "Enter the HTTPS origin of your household site."
            return
        }
        let origin = value.hasSuffix("/") ? String(value.dropLast()) : value
        if origin != site {
            board = nil
            personID = 0
            site = origin
        } else {
            Task { await load() }
        }
        setup = false
    }

    private func load() async {
        guard let api else { return }
        let requestID = UUID()
        loadID = requestID
        loading = true
        defer { if loadID == requestID { loading = false } }
        let origin = site
        do {
            let result = try await api.board()
            guard !Task.isCancelled, origin == site, loadID == requestID else { return }
            board = result
            if !result.people.contains(where: { $0.id == personID && $0.active != 0 }) { personID = 0 }
        } catch {
            if !Task.isCancelled && origin == site && loadID == requestID { self.error = error.localizedDescription }
        }
    }

    private func save(_ change: PendingChange) async {
        guard let api, change.actor == personID, personID > 0 else { return }
        saving = true
        defer { saving = false }
        do {
            try await api.update(.init(actorPersonId: change.actor, id: change.assignment.id, action: change.action))
            await load()
        } catch {
            await load()
            self.error = error.localizedDescription
        }
    }

    private let reminderID = "household.daily-check-in"

    private func refreshLocalReminder() async {
        localReminderOn = await UNUserNotificationCenter.current().pendingNotificationRequests()
            .contains { $0.identifier == reminderID }
    }

    private func toggleLocalReminder() async {
        let center = UNUserNotificationCenter.current()
        if localReminderOn {
            center.removePendingNotificationRequests(withIdentifiers: [reminderID])
            localReminderOn = false
            return
        }
        do {
            guard try await center.requestAuthorization(options: [.alert, .sound]) else {
                error = "Allow Household Chores notifications in system settings."
                return
            }
            let content = UNMutableNotificationContent()
            content.title = "Household Chores"
            content.body = "Check what’s ready to do today."
            content.sound = .default
            let trigger = UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: 18, minute: 0), repeats: true)
            try await center.add(UNNotificationRequest(identifier: reminderID, content: content, trigger: trigger))
            localReminderOn = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    private struct PendingChange {
        let assignment: Assignment
        let action: AssignmentMutation.Action
        let actor: Int

        var label: String {
            switch action {
            case .complete: "Done"
            case .undo: "Undo completion"
            case .coverMissed: "I covered it"
            }
        }
    }
}
