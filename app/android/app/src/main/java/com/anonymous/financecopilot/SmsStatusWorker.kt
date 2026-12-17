package com.anonymous.financecopilot

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class SmsStatusWorker(
  appContext: Context,
  workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

  override fun doWork(): Result {
    val jobId = inputData.getString("jobId")?.trim().orEmpty()
    if (jobId.isEmpty()) return Result.failure()

    val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val apiBaseUrl = prefs.getString(KEY_API_URL, "")?.trim()?.trimEnd('/').orEmpty()
    val authToken = prefs.getString(KEY_AUTH_TOKEN, "")?.trim().orEmpty()
    if (apiBaseUrl.isEmpty() || authToken.isEmpty()) return Result.failure()

    var connection: HttpURLConnection? = null
    return try {
      val url = URL("$apiBaseUrl/api/sms/preview/$jobId")
      connection = (url.openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = 15_000
        readTimeout = 20_000
        setRequestProperty("Authorization", "Bearer $authToken")
        setRequestProperty("Accept", "application/json")
      }
      val code = connection.responseCode
      if (code in listOf(401, 403, 404)) return Result.failure()
      if (code !in 200..299) {
        return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.failure()
      }

      val body = connection.inputStream.bufferedReader().use { it.readText() }
      val json = JSONObject(body)
      val status = json.optString("status", "")
      if (status != "completed" && status != "failed") {
        return if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.failure()
      }

      saveCompletedReview(applicationContext, jobId, status, json)
      notifyCompletion(applicationContext, jobId, status, json)
      Result.success()
    } catch (_: Exception) {
      if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.failure()
    } finally {
      connection?.disconnect()
    }
  }

  private fun saveCompletedReview(context: Context, jobId: String, status: String, json: JSONObject) {
    val resultObj = json.optJSONObject("result")
    val entry = JSONObject().apply {
      put("jobId", jobId)
      put("status", status)
      put("error", if (json.isNull("error")) JSONObject.NULL else json.optString("error", ""))
      if (resultObj != null) put("result", resultObj)
    }
    synchronized(PREFS_LOCK) {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val existingRaw = prefs.getString(KEY_COMPLETED_REVIEWS, "[]") ?: "[]"
      val existing = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
      val next = JSONArray()
      for (i in 0 until existing.length()) {
        val item = existing.optJSONObject(i) ?: continue
        if (item.optString("jobId") != jobId) next.put(item)
      }
      next.put(entry)
      prefs.edit().putString(KEY_COMPLETED_REVIEWS, next.toString()).apply()
    }
  }

  private fun notifyCompletion(context: Context, jobId: String, status: String, json: JSONObject) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val channel = NotificationChannel(
        CHANNEL_ID,
        "SMS import updates",
        NotificationManager.IMPORTANCE_DEFAULT
      )
      manager.createNotificationChannel(channel)
    }

    val resultObj = json.optJSONObject("result")
    val candidates = resultObj?.optJSONArray("candidates")?.length() ?: 0
    val retryable = resultObj?.optInt("retryable", 0) ?: 0
    val title = if (status == "completed") "SMS scan complete" else "SMS scan needs attention"
    val text = if (status == "failed") {
      "Open Finance Copilot to check the scan and retry."
    } else {
      val noun = if (candidates == 1) "transaction" else "transactions"
      val retrySuffix = if (retryable > 0) " · $retryable need retry" else ""
      "$candidates $noun ready for review$retrySuffix. Open FinSight to review."
    }

    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val pendingIntent = launchIntent?.let {
      PendingIntent.getActivity(
        context,
        jobId.hashCode(),
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    val iconRes = context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_dialog_info
    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(iconRes)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .build()

    NotificationManagerCompat.from(context).notify(jobId.hashCode(), notification)
  }

  companion object {
    const val PREFS_NAME = "finsight_sms_worker"
    const val KEY_API_URL = "api_url"
    const val KEY_AUTH_TOKEN = "auth_token"
    const val KEY_COMPLETED_REVIEWS = "completed_reviews"
    const val WORK_TAG = "sms-job-monitor"
    private const val CHANNEL_ID = "sms-import"
    private const val MAX_ATTEMPTS = 20
    val PREFS_LOCK = Any()
  }
}
