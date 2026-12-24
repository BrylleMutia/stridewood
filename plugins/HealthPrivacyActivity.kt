package __PACKAGE__

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast

/**
 * Opened by the privacy policy link in Health Connect: shows the policy in the browser
 * and closes itself. Copied into the Android project by `withHealthPrivacyLink.js`, which
 * fills in the package and the address.
 *
 * Any app may start it, so it never reads the intent it was started with.
 */
class HealthPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // The browser gets its own task: going back from it shows Health Connect again.
    val browser = Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_URL))
      .addCategory(Intent.CATEGORY_BROWSABLE)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      startActivity(browser)
    } catch (e: ActivityNotFoundException) {
      Toast.makeText(applicationContext, "No browser found: $PRIVACY_URL", Toast.LENGTH_LONG).show()
    }
    // Android crashes a Theme.NoDisplay activity that is still open when it resumes.
    finish()
  }

  private companion object {
    const val PRIVACY_URL = "__PRIVACY_URL__"
  }
}
