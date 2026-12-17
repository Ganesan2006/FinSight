import Foundation
import Security

enum SmsShortcutsStorage {
  private static let keychainService = "com.anonymous.financecopilot.sms"
  private static let keychainAccount = "auth_token"
  private static let apiUrlKey = "finsight.ios.sms.api_url"
  private static let activeJobsKey = "finsight.ios.sms.active_jobs"
  private static let pendingMessagesKey = "finsight.ios.sms.pending_messages"
  private static let lock = NSLock()

  static func saveAuth(apiBaseUrl: String, authToken: String) {
    let cleanUrl = apiBaseUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    let cleanToken = authToken.trimmingCharacters(in: .whitespacesAndNewlines)
    UserDefaults.standard.set(cleanUrl, forKey: apiUrlKey)
    saveTokenToKeychain(cleanToken)
  }

  static func clearAuth() {
    lock.lock()
    defer { lock.unlock() }
    UserDefaults.standard.removeObject(forKey: apiUrlKey)
    UserDefaults.standard.removeObject(forKey: activeJobsKey)
    UserDefaults.standard.removeObject(forKey: pendingMessagesKey)
    deleteTokenFromKeychain()
  }

  static func loadCredentials() -> (apiBaseUrl: String, authToken: String)? {
    guard
      let apiUrl = UserDefaults.standard.string(forKey: apiUrlKey),
      !apiUrl.isEmpty,
      let token = readTokenFromKeychain(),
      !token.isEmpty
    else {
      return nil
    }
    return (apiUrl, token)
  }

  static func addActiveJobId(_ jobId: String) {
    lock.lock()
    defer { lock.unlock() }
    var jobs = UserDefaults.standard.stringArray(forKey: activeJobsKey) ?? []
    if !jobs.contains(jobId) {
      jobs.append(jobId)
      UserDefaults.standard.set(jobs, forKey: activeJobsKey)
    }
  }

  static func getActiveJobIds() -> [String] {
    lock.lock()
    defer { lock.unlock() }
    return UserDefaults.standard.stringArray(forKey: activeJobsKey) ?? []
  }

  static func removeActiveJobId(_ jobId: String) {
    lock.lock()
    defer { lock.unlock() }
    let remaining = (UserDefaults.standard.stringArray(forKey: activeJobsKey) ?? []).filter { $0 != jobId }
    if remaining.isEmpty {
      UserDefaults.standard.removeObject(forKey: activeJobsKey)
    } else {
      UserDefaults.standard.set(remaining, forKey: activeJobsKey)
    }
  }

  static func enqueuePendingMessage(_ message: [String: Any]) {
    lock.lock()
    defer { lock.unlock() }
    var queue = loadPendingMessagesLocked()
    queue.append(message)
    if queue.count > 100 {
      queue = Array(queue.suffix(100))
    }
    if let data = try? JSONSerialization.data(withJSONObject: queue) {
      UserDefaults.standard.set(data, forKey: pendingMessagesKey)
    }
  }

  static func consumePendingMessagesJson() -> String {
    lock.lock()
    defer { lock.unlock() }
    let queue = loadPendingMessagesLocked()
    UserDefaults.standard.removeObject(forKey: pendingMessagesKey)
    guard !queue.isEmpty, let data = try? JSONSerialization.data(withJSONObject: queue), let json = String(data: data, encoding: .utf8) else {
      return "[]"
    }
    return json
  }

  private static func loadPendingMessagesLocked() -> [[String: Any]] {
    guard
      let data = UserDefaults.standard.data(forKey: pendingMessagesKey),
      let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
    else {
      return []
    }
    return array
  }

  static func isLikelyTransactionSms(_ body: String) -> Bool {
    let clean = body.trimmingCharacters(in: .whitespacesAndNewlines)
    if clean.count < 10 { return false }
    let range = NSRange(clean.startIndex..<clean.endIndex, in: clean)
    if failedRegex.firstMatch(in: clean, options: [], range: range) != nil { return false }
    return eventRegex.firstMatch(in: clean, options: [], range: range) != nil &&
      amountRegex.firstMatch(in: clean, options: [], range: range) != nil
  }

  private static let eventRegex = try! NSRegularExpression(
    pattern: #"\b(debited|credited|spent|charged|paid\s+(?:to|towards|for)|withdrawn|withdrawal|transferred|auto[- ]debit(?:ed)?)\b|\bsent\b.{0,40}\bto\b|\breceived\b.{0,40}\bfrom\b|\bpayment\b.{0,40}\b(?:successful|successfully|completed|received)\b|\b(?:purchase|transaction|txn)\b.{0,40}\b(?:at|to|from|using|successful|completed|approved)\b|\bstanding instruction\b.{0,100}\bexecuted\b|\brefund(?:ed)?\b.{0,40}\b(?:credited|received|processed|successful)\b|\bcashback\b.{0,30}\b(?:credited|received)\b"#,
    options: [.caseInsensitive, .dotMatchesLineSeparators]
  )
  private static let amountRegex = try! NSRegularExpression(
    pattern: #"(?:₹|\$|€|£)\s*\d[\d,]*(?:\.\d{1,2})?|\b(?:rs\.?|inr|usd|eur|gbp|aed|sgd|cad|aud)\s*\d[\d,]*(?:\.\d{1,2})?\b|\b\d[\d,]*(?:\.\d{1,2})?\s*(?:inr|usd|eur|gbp|aed|sgd|cad|aud)\b|\b(?:amount|amt)\s*(?:of|is|:)?\s*(?:(?:rs\.?|inr|usd|eur|gbp|aed|sgd|cad|aud)\s*)?\d[\d,]*(?:\.\d{1,2})?\b"#,
    options: [.caseInsensitive]
  )
  private static let failedRegex = try! NSRegularExpression(
    pattern: #"\b(?:transaction|payment)\b.{0,40}\b(?:declined|failed|unsuccessful|not completed)\b|\b(?:declined|failed|unsuccessful)\b.{0,40}\b(?:transaction|payment|purchase)\b"#,
    options: [.caseInsensitive, .dotMatchesLineSeparators]
  )

  private static func saveTokenToKeychain(_ token: String) {
    deleteTokenFromKeychain()
    guard let data = token.data(using: .utf8), !token.isEmpty else { return }
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
      kSecValueData as String: data
    ]
    SecItemAdd(query as CFDictionary, nil)
  }

  private static func readTokenFromKeychain() -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess, let data = item as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  private static func deleteTokenFromKeychain() {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainAccount
    ]
    SecItemDelete(query as CFDictionary)
  }
}
