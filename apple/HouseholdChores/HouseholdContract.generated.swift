// Generated from lib/household-contract.ts. Run npm run sync:swift.

struct Person: Codable, Sendable, Identifiable {
    let id: Int
    let name: String
    let active: Int
    let profileImage: String?

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case active
        case profileImage = "profile_image"
    }
}

struct Chore: Codable, Sendable, Identifiable {
    let id: Int
    let title: String
    let emoji: String
    let points: Int
    let frequency: String
    let days: String
    let active: Int
}

struct Assignment: Codable, Sendable, Identifiable {
    let id: Int
    let choreId: Int
    let personId: Int
    let scheduledDate: String
    let dueDate: String
    let availableDate: String
    let repeated: Bool
    let earlierSchedule: Bool
    let completedAt: String?
    let completedByPersonId: Int?
    let completedByName: String?
    let titleSnapshot: String
    let pointsSnapshot: Int
    let personName: String
    let emoji: String
    let recoveryOfAssignmentId: Int?
    let recoveredByPersonId: Int?
    enum Status: String, Codable, Sendable {
        case available
        case early
        case missed
        case completed
    }

    let status: Status
    let canCover: Bool

    private enum CodingKeys: String, CodingKey {
        case id
        case choreId = "chore_id"
        case personId = "person_id"
        case scheduledDate = "scheduled_date"
        case dueDate = "due_date"
        case availableDate = "available_date"
        case repeated
        case earlierSchedule = "earlier_schedule"
        case completedAt = "completed_at"
        case completedByPersonId = "completed_by_person_id"
        case completedByName = "completed_by_name"
        case titleSnapshot = "title_snapshot"
        case pointsSnapshot = "points_snapshot"
        case personName = "person_name"
        case emoji
        case recoveryOfAssignmentId = "recovery_of_assignment_id"
        case recoveredByPersonId = "recovered_by_person_id"
        case status
        case canCover = "can_cover"
    }
}

struct BoardEvent: Codable, Sendable, Identifiable {
    let id: Int
    let actorName: String
    let message: String
    let createdAt: String

    private enum CodingKeys: String, CodingKey {
        case id
        case actorName = "actor_name"
        case message
        case createdAt = "created_at"
    }
}

struct PersonRequest: Codable, Sendable, Identifiable {
    let id: Int
    let name: String
    let status: String
    let personId: Int?

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case status
        case personId = "person_id"
    }
}

struct Preference: Codable, Sendable {
    let personId: Int
    let choreId: Int
    let strength: Int
    let updatedAt: String

    private enum CodingKeys: String, CodingKey {
        case personId = "person_id"
        case choreId = "chore_id"
        case strength
        case updatedAt = "updated_at"
    }
}

struct Trade: Codable, Sendable, Identifiable {
    let id: Int
    let requesterId: Int
    let recipientId: Int
    let offeredAssignmentId: Int
    let requestedAssignmentId: Int
    let status: String
    let createdAt: String
    let respondedAt: String?
    let requesterName: String
    let recipientName: String
    let offeredTitle: String
    let requestedTitle: String

    private enum CodingKeys: String, CodingKey {
        case id
        case requesterId = "requester_id"
        case recipientId = "recipient_id"
        case offeredAssignmentId = "offered_assignment_id"
        case requestedAssignmentId = "requested_assignment_id"
        case status
        case createdAt = "created_at"
        case respondedAt = "responded_at"
        case requesterName = "requester_name"
        case recipientName = "recipient_name"
        case offeredTitle = "offered_title"
        case requestedTitle = "requested_title"
    }
}

struct HouseholdBoard: Codable, Sendable {
    let today: String
    let weekStart: String
    let people: [Person]
    let chores: [Chore]
    let assignments: [Assignment]
    let events: [BoardEvent]
    let pendingRequests: [PersonRequest]
    let preferences: [Preference]
    let trades: [Trade]
    let myRequest: PersonRequest?
    let isRonApprover: Bool
    let approvalConfigured: Bool
}

struct AssignmentMutation: Codable, Sendable {
    let actorPersonId: Int
    let id: Int
    enum Action: String, Codable, Sendable {
        case complete
        case undo
        case coverMissed
    }

    let action: Action
}
