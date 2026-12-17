package com.anonymous.financecopilot

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.TimeUnit

class SmsReaderModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "SmsReader"

  @ReactMethod
  fun readRecent(limit: Int, promise: Promise) {
    readInboxBatch(limit = limit, beforeTimestamp = 0L, afterTimestamp = 0L, filterTransactions = false, maxRawScan = limit.coerceIn(1, 100), wrapMeta = false, promise = promise)
  }

  @ReactMethod
  fun readBatch(
    limit: Int,
    beforeTimestamp: Double,
    afterTimestamp: Double,
    filterTransactions: Boolean,
    maxRawScan: Int,
    promise: Promise
  ) {
    readInboxBatch(
      limit = limit,
      beforeTimestamp = beforeTimestamp.toLong().coerceAtLeast(0L),
      afterTimestamp = afterTimestamp.toLong().coerceAtLeast(0L),
      filterTransactions = filterTransactions,
      maxRawScan = maxRawScan.coerceIn(100, 3000),
      wrapMeta = true,
      promise = promise
    )
  }

  private fun readInboxBatch(
    limit: Int,
    beforeTimestamp: Long,
    afterTimestamp: Long,
    filterTransactions: Boolean,
    maxRawScan: Int,
    wrapMeta: Boolean,
    promise: Promise
  ) {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
      promise.reject("E_SMS_PERMISSION", "SMS access has not been granted.")
      return
    }

    Thread {
      try {
        val messages = Arguments.createArray()
        val safeLimit = limit.coerceIn(1, 100)
        val columns = arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE)
        val clauses = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (afterTimestamp > 0L) {
          clauses.add("${Telephony.Sms.DATE} > ?")
          args.add(afterTimestamp.toString())
        }
        if (beforeTimestamp > 0L) {
          clauses.add("${Telephony.Sms.DATE} < ?")
          args.add(beforeTimestamp.toString())
        }
        val selection = if (clauses.isEmpty()) null else clauses.joinToString(" AND ")
        val selectionArgs = if (args.isEmpty()) null else args.toTypedArray()

        var rawCount = 0
        var matchedCount = 0
        var oldestDate = 0L
        var hasMore = false

        context.contentResolver.query(
          Telephony.Sms.Inbox.CONTENT_URI,
          columns,
          selection,
          selectionArgs,
          "${Telephony.Sms.DATE} DESC"
        )?.use { cursor ->
          val idIndex = cursor.getColumnIndexOrThrow(Telephony.Sms._ID)
          val addressIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
          val bodyIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
          val dateIndex = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)

          while (cursor.moveToNext()) {
            if (matchedCount >= safeLimit || rawCount >= maxRawScan) {
              hasMore = true
              break
            }
            rawCount++
            val body = cursor.getString(bodyIndex) ?: ""
            val dateMs = cursor.getLong(dateIndex)
            oldestDate = dateMs
            if (filterTransactions && !isLikelyTransactionSms(body)) {
              continue
            }
            val message = Arguments.createMap()
            message.putString("id", cursor.getString(idIndex))
            message.putString("sender", cursor.getString(addressIndex) ?: "")
            message.putString("body", body)
            message.putDouble("timestamp", dateMs.toDouble())
            messages.pushMap(message)
            matchedCount++
          }
        }

        if (!wrapMeta) {
          promise.resolve(messages)
          return@Thread
        }

        val payload = Arguments.createMap().apply {
          putArray("messages", messages)
          putInt("scannedRaw", rawCount)
          putBoolean("hasMore", hasMore)
          if (oldestDate > 0L) putDouble("nextBeforeTimestamp", oldestDate.toDouble())
          else putNull("nextBeforeTimestamp")
        }
        promise.resolve(payload)
      } catch (error: Exception) {
        promise.reject("E_SMS_READ", "Could not read recent inbox messages.", error)
      }
    }.start()
  }

  @ReactMethod
  fun scheduleJobMonitor(jobId: String, apiBaseUrl: String, authToken: String, promise: Promise) {
    try {
      val cleanJobId = jobId.trim()
      val cleanUrl = apiBaseUrl.trim().trimEnd('/')
      val cleanToken = authToken.trim()
      if (cleanJobId.isEmpty() || cleanUrl.isEmpty() || cleanToken.isEmpty()) {
        promise.resolve(false)
        return
      }
      synchronized(SmsStatusWorker.PREFS_LOCK) {
        context.getSharedPreferences(SmsStatusWorker.PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .putString(SmsStatusWorker.KEY_API_URL, cleanUrl)
          .putString(SmsStatusWorker.KEY_AUTH_TOKEN, cleanToken)
          .apply()
      }
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()
      val request = OneTimeWorkRequestBuilder<SmsStatusWorker>()
        .setConstraints(constraints)
        .setInitialDelay(15, TimeUnit.SECONDS)
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        .setInputData(workDataOf("jobId" to cleanJobId))
        .addTag(SmsStatusWorker.WORK_TAG)
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork(
        "sms-job-$cleanJobId",
        ExistingWorkPolicy.REPLACE,
        request
      )
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("E_WORKMANAGER", "Could not schedule background SMS job monitor.", error)
    }
  }

  @ReactMethod
  fun cancelJobMonitor(jobId: String, promise: Promise) {
    try {
      WorkManager.getInstance(context).cancelUniqueWork("sms-job-${jobId.trim()}")
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun cancelAllJobMonitors(promise: Promise) {
    try {
      WorkManager.getInstance(context).cancelAllWorkByTag(SmsStatusWorker.WORK_TAG)
      synchronized(SmsStatusWorker.PREFS_LOCK) {
        context.getSharedPreferences(SmsStatusWorker.PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .remove(SmsStatusWorker.KEY_AUTH_TOKEN)
          .remove(SmsStatusWorker.KEY_COMPLETED_REVIEWS)
          .apply()
      }
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun consumeCompletedReviews(promise: Promise) {
    try {
      val raw = synchronized(SmsStatusWorker.PREFS_LOCK) {
        val prefs = context.getSharedPreferences(SmsStatusWorker.PREFS_NAME, Context.MODE_PRIVATE)
        val value = prefs.getString(SmsStatusWorker.KEY_COMPLETED_REVIEWS, "[]") ?: "[]"
        prefs.edit().remove(SmsStatusWorker.KEY_COMPLETED_REVIEWS).apply()
        value
      }
      promise.resolve(raw)
    } catch (error: Exception) {
      promise.reject("E_SMS_REVIEWS", "Could not read completed SMS reviews.", error)
    }
  }

  private fun isLikelyTransactionSms(body: String): Boolean {
    val clean = body.trim()
    if (clean.length < 10) return false
    if (FAILED_RE.containsMatchIn(clean)) return false
    return EVENT_RE.containsMatchIn(clean) && AMOUNT_RE.containsMatchIn(clean)
  }

  companion object {
    private val EVENT_RE = Regex(
      """\b(debited|credited|spent|charged|paid\s+(?:to|towards|for)|withdrawn|withdrawal|transferred|auto[- ]debit(?:ed)?)\b|\bsent\b.{0,40}\bto\b|\breceived\b.{0,40}\bfrom\b|\bpayment\b.{0,40}\b(?:successful|successfully|completed|received)\b|\b(?:purchase|transaction|txn)\b.{0,40}\b(?:at|to|from|using|successful|completed|approved)\b|\bstanding instruction\b.{0,100}\bexecuted\b|\brefund(?:ed)?\b.{0,40}\b(?:credited|received|processed|successful)\b|\bcashback\b.{0,30}\b(?:credited|received)\b""",
      setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)
    )
    private val AMOUNT_RE = Regex(
      """(?:₹|\$|€|£)\s*\d[\d,]*(?:\.\d{1,2})?|\b(?:rs\.?|inr|usd|eur|gbp|aed|sgd|cad|aud)\s*\d[\d,]*(?:\.\d{1,2})?\b|\b\d[\d,]*(?:\.\d{1,2})?\s*(?:inr|usd|eur|gbp|aed|sgd|cad|aud)\b|\b(?:amount|amt)\s*(?:of|is|:)?\s*(?:(?:rs\.?|inr|usd|eur|gbp|aed|sgd|cad|aud)\s*)?\d[\d,]*(?:\.\d{1,2})?\b""",
      RegexOption.IGNORE_CASE
    )
    private val FAILED_RE = Regex(
      """\b(?:transaction|payment)\b.{0,40}\b(?:declined|failed|unsuccessful|not completed)\b|\b(?:declined|failed|unsuccessful)\b.{0,40}\b(?:transaction|payment|purchase)\b""",
      setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)
    )
  }
}
