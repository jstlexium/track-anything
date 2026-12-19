package com.jstlexium.manageeverything.games

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.text.DateFormat
import java.text.NumberFormat
import java.util.Date

// Widget de l'écran d'accueil : rang Valorant (icône, nom, RR) et offres du jour (image, nom, prix), tels que l'app
// les a lus la dernière fois. Le JS envoie widget.json par l'action « widget » ; les images y sont téléchargées
// (store) : le widget n'a pas de réseau. Petit format = rang seul, grand = rang + boutique (suit le redimensionnement).
class RankWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, build(ctx, manager.getAppWidgetOptions(id)))
    }

    // Avant Android 12 : le lanceur ne choisit pas la mise en page, on la refait à chaque redimensionnement.
    override fun onAppWidgetOptionsChanged(ctx: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        manager.updateAppWidget(id, build(ctx, options))
    }

    companion object {
        private val SHOP = intArrayOf(R.id.w_s0, R.id.w_s1, R.id.w_s2, R.id.w_s3)
        private val SHOP_IMG = intArrayOf(R.id.w_s0_img, R.id.w_s1_img, R.id.w_s2_img, R.id.w_s3_img)
        private val SHOP_NAME = intArrayOf(R.id.w_s0_name, R.id.w_s1_name, R.id.w_s2_name, R.id.w_s3_name)
        private val SHOP_PRICE = intArrayOf(R.id.w_s0_price, R.id.w_s1_price, R.id.w_s2_price, R.id.w_s3_price)
        private val SHOP_BAR = intArrayOf(R.id.w_s0_bar, R.id.w_s1_bar, R.id.w_s2_bar, R.id.w_s3_bar)
        private val SHOP_VP = intArrayOf(R.id.w_s0_vp, R.id.w_s1_vp, R.id.w_s2_vp, R.id.w_s3_vp)

        fun file(ctx: Context) = File(ctx.filesDir, "widget.json")
        private fun dir(ctx: Context) = File(ctx.filesDir, "widget").apply { mkdirs() }
        private fun cached(ctx: Context, url: String) = File(dir(ctx),
            MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) } + ".png")

        /** Données envoyées par le JS : images téléchargées (réduites) avant d'écrire, anciennes images effacées. */
        fun store(ctx: Context, data: String) {
            val w = JSONObject(data)
            val urls = mutableListOf(w.optString("rankIcon"), w.optString("vp"))
            val shop = w.optJSONArray("shop")
            for (i in 0 until (shop?.length() ?: 0)) shop?.optJSONObject(i)?.let { urls += it.optString("image") }
            val keep = urls.filter { it.startsWith("https://") }.map { url ->
                cached(ctx, url).also { f -> if (!f.exists()) try { download(url, f) } catch (_: Exception) { } }
            }.toSet()
            dir(ctx).listFiles()?.forEach { if (it !in keep) it.delete() }
            file(ctx).writeText(data)
            refresh(ctx)
        }

        private fun download(url: String, to: File) {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 10000
            c.readTimeout = 15000
            val src = c.inputStream.use { BitmapFactory.decodeStream(it) } ?: return
            // 256 px max : les RemoteViews ont une limite de mémoire pour les images.
            val k = minOf(1f, 256f / maxOf(src.width, src.height))
            val bmp = if (k < 1f) Bitmap.createScaledBitmap(src, (src.width * k).toInt().coerceAtLeast(1), (src.height * k).toInt().coerceAtLeast(1), true) else src
            val tmp = File(to.path + ".tmp")
            tmp.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
            tmp.renameTo(to)
        }

        fun refresh(ctx: Context) {
            val manager = AppWidgetManager.getInstance(ctx)
            for (id in manager.getAppWidgetIds(ComponentName(ctx, RankWidget::class.java)))
                manager.updateAppWidget(id, build(ctx, manager.getAppWidgetOptions(id)))
        }

        private fun build(ctx: Context, options: Bundle?): RemoteViews {
            val w = try { JSONObject(file(ctx).readText()) } catch (_: Exception) { JSONObject() }
            if (Build.VERSION.SDK_INT >= 31) {
                return RemoteViews(mapOf(SizeF(100f, 40f) to views(ctx, w, false), SizeF(200f, 105f) to views(ctx, w, true)))
            }
            val tall = (options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT) ?: 0) >= 105
            return views(ctx, w, tall)
        }

        private fun bitmap(ctx: Context, url: String): Bitmap? =
            if (url.isEmpty()) null else cached(ctx, url).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }

        private fun color(hex: String, fallback: Int) = try { Color.parseColor(hex) } catch (_: Exception) { fallback }

        private fun views(ctx: Context, w: JSONObject, full: Boolean): RemoteViews {
            val v = RemoteViews(ctx.packageName, if (full) R.layout.widget_rank else R.layout.widget_rank_small)
            val rank = w.optString("rank")
            v.setTextViewText(R.id.w_player, w.optString("player").ifEmpty { "Valorant" })
            v.setTextViewText(R.id.w_rank, rank.ifEmpty { "Ouvre ta Carrière" })
            v.setTextColor(R.id.w_rank, color(w.optString("color"), Color.WHITE))
            v.setTextViewText(R.id.w_rr, "${w.optInt("rr")} RR")
            v.setViewVisibility(R.id.w_rr, if (w.isNull("rr")) View.GONE else View.VISIBLE)
            val icon = bitmap(ctx, w.optString("rankIcon"))
            if (icon != null) v.setImageViewBitmap(R.id.w_rank_icon, icon)
            v.setViewVisibility(R.id.w_rank_icon, if (icon != null) View.VISIBLE else View.GONE)

            if (full) {
                // Offres du jour : cachées une fois la boutique tournée (relue à la prochaine ouverture de la Boutique).
                val shop = w.optJSONArray("shop")
                val end = w.optLong("shopEnd")
                val live = shop != null && shop.length() > 0 && shop.optJSONObject(0) != null && end > System.currentTimeMillis()
                v.setViewVisibility(R.id.w_shop_box, if (live) View.VISIBLE else View.GONE)
                v.setViewVisibility(R.id.w_shop_none, if (live) View.GONE else View.VISIBLE)
                if (live) {
                    v.setTextViewText(R.id.w_shop_title, "Boutique · jusqu'à " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(end)))
                    val vp = bitmap(ctx, w.optString("vp"))
                    for (i in SHOP.indices) {
                        val o = shop!!.optJSONObject(i)
                        v.setViewVisibility(SHOP[i], if (o != null) View.VISIBLE else View.INVISIBLE)
                        if (o == null) continue
                        val img = bitmap(ctx, o.optString("image"))
                        if (img != null) v.setImageViewBitmap(SHOP_IMG[i], img) else v.setImageViewResource(SHOP_IMG[i], android.R.color.transparent)
                        v.setTextViewText(SHOP_NAME[i], o.optString("name"))
                        v.setTextViewText(SHOP_PRICE[i], NumberFormat.getIntegerInstance().format(o.optLong("price")))
                        v.setInt(SHOP_BAR[i], "setBackgroundColor", color(o.optString("color"), 0x33FFFFFF))
                        if (vp != null) v.setImageViewBitmap(SHOP_VP[i], vp)
                        v.setViewVisibility(SHOP_VP[i], if (vp != null) View.VISIBLE else View.GONE)
                    }
                }
            }

            val open = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE))
            return v
        }
    }
}
