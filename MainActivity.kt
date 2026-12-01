package com.kj.virtualphone512

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*

class MainActivity : Activity() {
    private val bg = Color.rgb(7, 11, 9)
    private val panel = Color.rgb(17, 25, 20)
    private val green = Color.rgb(57, 255, 20)
    private lateinit var root: LinearLayout
    private lateinit var apps: List<android.content.pm.ResolveInfo>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        loadApps()
        showHome()
    }

    private fun loadApps() {
        val i = Intent(Intent.ACTION_MAIN, null).addCategory(Intent.CATEGORY_LAUNCHER)
        apps = packageManager.queryIntentActivities(i, PackageManager.MATCH_ALL)
            .filter { it.activityInfo.packageName != packageName }
            .sortedBy { it.loadLabel(packageManager).toString().lowercase() }
    }

    private fun base(): LinearLayout {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(22, 26, 22, 18)
            setBackgroundColor(bg)
            layoutParams = ViewGroup.LayoutParams(-1, -1)
        }
        return layout
    }

    private fun label(text: String, size: Float, color: Int = Color.WHITE, bold: Boolean = false): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER_VERTICAL
        }

    private fun button(text: String, action: () -> Unit): TextView =
        TextView(this).apply {
            this.text = text
            textSize = 15f
            setTextColor(green)
            gravity = Gravity.CENTER
            setPadding(14, 13, 14, 13)
            setBackgroundColor(panel)
            isClickable = true
            isFocusable = true
            setOnClickListener { action() }
        }

    private fun showHome() {
        root = base()
        root.addView(label("KJ VIRTUAL PHONE", 23f, green, true))
        root.addView(label("512  •  OFFLINE-FIRST ANDROID LAUNCHER", 11f, Color.LTGRAY))
        val time = label(java.text.SimpleDateFormat("EEE, dd MMM  •  HH:mm", java.util.Locale.getDefault()).format(java.util.Date()), 14f)
        time.setPadding(0, 16, 0, 18)
        root.addView(time)

        val search = EditText(this).apply {
            hint = "Search apps on this phone"
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            textSize = 15f
            setSingleLine(true)
            setPadding(14, 12, 14, 12)
            setBackgroundColor(panel)
        }
        root.addView(search)
        search.setOnEditorActionListener { v, _, _ ->
            val q = v.text.toString().trim()
            showDrawer(q)
            true
        }

        val grid = GridLayout(this).apply {
            columnCount = 2
            useDefaultMargins = true
            setPadding(0, 20, 0, 12)
        }
        listOf(
            "ALL APPS" to { showDrawer("") },
            "NOTES" to { showNotes() },
            "SETTINGS" to { showSettings() },
            "STORAGE" to { showStorage() }
        ).forEach { item ->
            val b = button(item.first, item.second)
            val p = GridLayout.LayoutParams().apply {
                width = 0
                height = 58
                columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                setMargins(5, 5, 5, 5)
            }
            grid.addView(b, p)
        }
        root.addView(grid)
        root.addView(label("FREQUENT APPS", 12f, green, true))
        val frequent = apps.take(8)
        frequent.forEach { info ->
            val row = TextView(this).apply {
                text = "▣   ${info.loadLabel(packageManager)}"
                textSize = 15f
                setTextColor(Color.WHITE)
                setPadding(12, 11, 12, 11)
                setOnClickListener { launch(info.activityInfo.packageName) }
            }
            root.addView(row)
        }
        root.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))
        root.addView(label("KJ SYSTEM  •  LOCAL MODE READY", 11f, green))
        setContentView(root)
    }

    private fun showDrawer(query: String) {
        root = base()
        root.addView(button("← HOME") { showHome() })
        root.addView(label("APP DRAWER", 21f, green, true))
        val scroll = ScrollView(this)
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        apps.filter { it.loadLabel(packageManager).toString().contains(query, true) }
            .forEach { info ->
                val row = TextView(this).apply {
                    text = "▣   ${info.loadLabel(packageManager)}"
                    textSize = 16f
                    setTextColor(Color.WHITE)
                    setPadding(12, 13, 12, 13)
                    setOnClickListener { launch(info.activityInfo.packageName) }
                }
                list.addView(row)
            }
        scroll.addView(list)
        root.addView(scroll)
        setContentView(root)
    }

    private fun launch(pkg: String) {
        try {
            startActivity(packageManager.getLaunchIntentForPackage(pkg))
        } catch (_: Exception) {
            Toast.makeText(this, "App could not be opened", Toast.LENGTH_SHORT).show()
        }
    }

    private fun showNotes() {
        val prefs = getSharedPreferences("kj_local", MODE_PRIVATE)
        root = base()
        root.addView(button("← HOME") { showHome() })
        root.addView(label("OFFLINE NOTES", 21f, green, true))
        val edit = EditText(this).apply {
            hint = "Write a note. It is saved on this phone."
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            gravity = Gravity.TOP
            minLines = 8
            setText(prefs.getString("notes", ""))
            setPadding(12, 12, 12, 12)
            setBackgroundColor(panel)
        }
        root.addView(edit, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(button("SAVE NOTE") {
            prefs.edit().putString("notes", edit.text.toString()).apply()
            Toast.makeText(this, "Saved on this phone", Toast.LENGTH_SHORT).show()
        })
        setContentView(root)
    }

    private fun showStorage() {
        val stat = android.os.StatFs(filesDir.absolutePath)
        val free = stat.availableBytes / (1024L * 1024L)
        val total = stat.totalBytes / (1024L * 1024L)
        root = base()
        root.addView(button("← HOME") { showHome() })
        root.addView(label("DEVICE STORAGE", 21f, green, true))
        root.addView(label("App-private storage filesystem", 14f))
        root.addView(label("Available: ${free} MB", 18f, Color.WHITE, true))
        root.addView(label("Filesystem total: ${total} MB", 14f, Color.LTGRAY))
        root.addView(label("This is not a 512 GB cloud drive. Actual capacity depends on your phone and connected storage.", 13f, Color.LTGRAY))
        setContentView(root)
    }

    private fun showSettings() {
        root = base()
        root.addView(button("← HOME") { showHome() })
        root.addView(label("KJ LAUNCHER SETTINGS", 21f, green, true))
        root.addView(label("To set KJ as your default Home app:", 15f, Color.WHITE, true))
        root.addView(label("1. Open Android Settings\n2. Apps → Default apps\n3. Home app / Digital assistant app\n4. Select KJ VIRTUAL PHONE 512", 15f))
        root.addView(button("OPEN ANDROID SETTINGS") {
            try { startActivity(Intent(android.provider.Settings.ACTION_SETTINGS)) } catch (_: Exception) {}
        })
        root.addView(label("Offline notes and launcher interface work locally. Cloud sync and AI require a separately configured service and internet.", 13f, Color.LTGRAY))
        setContentView(root)
    }

    override fun onBackPressed() { showHome() }
}
