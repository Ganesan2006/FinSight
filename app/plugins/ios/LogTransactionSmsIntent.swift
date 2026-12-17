import AppIntents
import Foundation
import UserNotifications

@available(iOS 16.0, *)
struct LogFinancialSmsIntent: AppIntent {
  static var title: LocalizedStringResource = "Log Payment SMS"
  static var description = IntentDescription("Filters and sends an incoming payment SMS to FinSight for review.")
  static var openAppWhenRun: Bool = false

  @Parameter(title: "Message Body")
  var smsBody: String

  @Parameter(title: "Sender")
  var sender: String?

  @Parameter(title: "Received At")
  var receivedAt: Date?

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let trimmedBody = String(smsBody.prefix(5000)).trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedBody.isEmpty, SmsShortcutsStorage.isLikelyTransactionSms(trimmedBody) else {
      return .result(dialog: "Ignored non-transaction SMS.")
    }

    let timestampMs = Int64(((receivedAt ?? Date()).timeIntervalSince1970) * 1000.0)
    let tzMinutes = TimeZone.current.secondsFromGMT() / 60
    let cleanSender = String((sender ?? "IOS-SHORTCUT").prefix(200))
    let message: [String: Any] = [
      "id": "ios-shortcut-\(timestampMs)",
      "sender": cleanSender.isEmpty ? "IOS-SHORTCUT" : cleanSender,
      "body": trimmedBody,
      "timestamp": timestampMs,
      "timezone_offset_minutes": tzMinutes
    ]

    guard let creds = SmsShortcutsStorage.loadCredentials() else {
      SmsShortcutsStorage.enqueuePendingMessage(message)
      return .result(dialog: "Saved SMS locally. Open FinSight and sign in to parse it.")
    }

    guard let url = URL(string: "\(creds.apiBaseUrl)/api/sms/preview") else {
      SmsShortcutsStorage.enqueuePendingMessage(message)
      return .result(dialog: "Invalid backend URL; saved SMS for app sync.")
    }

    var request = URLRequest(url: url, timeoutInterval: 15.0)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(creds.authToken)", forHTTPHeaderField: "Authorization")
    request.httpBody = try JSONSerialization.data(withJSONObject: ["messages": [message]])

    do {
      let (data, response) = try await URLSession.shared.data(for: request)
      guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
        SmsShortcutsStorage.enqueuePendingMessage(message)
        return .result(dialog: "Saved SMS locally; FinSight will upload it next time you open the app.")
      }

      if
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let jobId = json["job_id"] as? String
      {
        SmsShortcutsStorage.addActiveJobId(jobId)
        await postLocalNotification(title: "Payment SMS sent to FinSight", body: "Open FinSight to review your parsed transaction.")
      }
      return .result(dialog: "Payment SMS queued in FinSight for review.")
    } catch {
      SmsShortcutsStorage.enqueuePendingMessage(message)
      return .result(dialog: "Network unavailable; saved SMS for FinSight sync.")
    }
  }

  private func postLocalNotification(title: String, body: String) async {
    let center = UNUserNotificationCenter.current()
    let settings = await center.notificationSettings()
    guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else {
      return
    }
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    let req = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
    try? await center.add(req)
  }
}

@available(iOS 16.0, *)
struct FinSightShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: LogFinancialSmsIntent(),
      phrases: ["Log payment SMS in \(.applicationName)"],
      shortTitle: "Log Payment SMS",
      systemImageName: "message.badge.filled.fill"
    )
  }
}
