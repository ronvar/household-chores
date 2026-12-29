import Foundation

struct HouseholdAPI {
    let baseURL: URL

    func board() async throws -> HouseholdBoard {
        var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let data = try await send(request)
        return try JSONDecoder().decode(HouseholdBoard.self, from: data)
    }

    func update(_ mutation: AssignmentMutation) async throws {
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(mutation)
        _ = try await send(request)
    }

    private var endpoint: URL { baseURL.appendingPathComponent("api").appendingPathComponent("household") }

    private func send(_ request: URLRequest) async throws -> Data {
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
            let message = try? JSONDecoder().decode(ServerError.self, from: data)
            throw RequestError(message: message?.error ?? "Couldn’t reach the household board.")
        }
        return data
    }

    private struct ServerError: Decodable { let error: String }
}

struct RequestError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}
