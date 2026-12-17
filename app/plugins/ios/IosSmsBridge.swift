import Foundation

@objc(IosSmsBridge)
class IosSmsBridge: NSObject {
  @objc
  static func requiresMainQueueSetup() -> Bool {
    return false
  }

  @objc
  func configureAuth(
    _ apiBaseUrl: String,
    authToken: String,
    resolver: RCTPromiseResolveBlock,
    rejecter: RCTPromiseRejectBlock
  ) {
    SmsShortcutsStorage.saveAuth(apiBaseUrl: apiBaseUrl, authToken: authToken)
    resolver(true)
  }

  @objc
  func clearAuth(_ resolver: RCTPromiseResolveBlock, rejecter: RCTPromiseRejectBlock) {
    SmsShortcutsStorage.clearAuth()
    resolver(true)
  }

  @objc
  func consumePendingShortcutMessages(
    _ resolver: RCTPromiseResolveBlock,
    rejecter: RCTPromiseRejectBlock
  ) {
    resolver(SmsShortcutsStorage.consumePendingMessagesJson())
  }

  @objc
  func getActiveShortcutJobIds(
    _ resolver: RCTPromiseResolveBlock,
    rejecter: RCTPromiseRejectBlock
  ) {
    resolver(SmsShortcutsStorage.getActiveJobIds())
  }

  @objc
  func removeShortcutJobId(
    _ jobId: String,
    resolver: RCTPromiseResolveBlock,
    rejecter: RCTPromiseRejectBlock
  ) {
    SmsShortcutsStorage.removeActiveJobId(jobId)
    resolver(true)
  }
}
