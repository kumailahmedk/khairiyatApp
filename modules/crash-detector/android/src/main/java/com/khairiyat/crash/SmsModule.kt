package com.khairiyat.crash

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.telephony.TelephonyManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsModule : Module() {
  private var picking: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("EmergencySms")
    Function("ready") { appContext.reactContext?.let { Sms.ready(it) } ?: false }
    /** False only when the phone is sure there is no SIM. No permission is needed to know this. */
    Function("hasSim") {
      val t = appContext.reactContext?.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
      t != null && t.phoneType != TelephonyManager.PHONE_TYPE_NONE && t.simState != TelephonyManager.SIM_STATE_ABSENT
    }
    AsyncFunction("send") { phone: String, text: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) promise.resolve(false) else Sms.send(context, phone, text) { promise.resolve(it) }
    }

    /** The phone's own contact list. Android gives access to the chosen number only, so no permission is needed. */
    AsyncFunction("pickContact") { promise: Promise ->
      picking?.resolve()
      picking = promise
      try {
        appContext.throwingActivity.startActivityForResult(Intent(Intent.ACTION_PICK, Phone.CONTENT_URI), PICK)
      } catch (e: Exception) {
        picking = null
        promise.resolve()
      }
    }
    OnActivityResult { activity, result ->
      if (result.requestCode == PICK) {
        val waiting = picking
        picking = null
        val contact = if (result.resultCode == Activity.RESULT_OK) read(activity, result.data) else null
        if (contact == null) waiting?.resolve() else waiting?.resolve(contact)
      }
    }
  }

  private fun read(activity: Activity, data: Intent?): Map<String, Any?>? {
    val uri = data?.data ?: return null
    return activity.contentResolver.query(uri, arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER), null, null, null)?.use {
      if (it.moveToFirst()) mapOf("name" to (it.getString(0) ?: ""), "phone" to (it.getString(1) ?: "")) else null
    }
  }

  private companion object {
    const val PICK = 4711
  }
}
