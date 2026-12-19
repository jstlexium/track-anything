package com.jstlexium.manageeverything.games

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.io.File
import java.text.DateFormat
import java.util.Date

// Widget de l'écran d'accueil : rang Valorant + RR et offres du jour, tels que l'app les a lus la dernière fois
// (le JS envoie widget.json par l'action « widget »). Pas de réseau ici : ouvrir l'app rafraîchit.
class RankWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        val views = views(ctx)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    companion object {
        fun file(ctx: Context) = File(ctx.filesDir, "widget.json")

        fun refresh(ctx: Context) {
            val manager = AppWidgetManager.getInstance(ctx)
            val ids = manager.getAppWidgetIds(ComponentName(ctx, RankWidget::class.java))
            if (ids.isNotEmpty()) manager.updateAppWidget(ids, views(ctx))
        }

        private fun views(ctx: Context): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_rank)
            val w = try { JSONObject(file(ctx).readText()) } catch (_: Exception) { JSONObject() }
            val rank = w.optString("rank")
            v.setTextViewText(R.id.w_player, w.optString("player").ifEmpty { "Valorant" })
            v.setTextViewText(R.id.w_rank, rank.ifEmpty { "Ouvre ta Carrière dans l'app" })
            v.setTextColor(R.id.w_rank, try { Color.parseColor(w.optString("color")) } catch (_: Exception) { Color.WHITE })
            v.setTextViewText(R.id.w_rr, if (w.isNull("rr") || !w.has("rr")) "" else "${w.optInt("rr")} RR")

            // Offres du jour : cachées une fois la boutique tournée (relue à la prochaine ouverture de la Boutique).
            val shop = w.optJSONArray("shop")
            val end = w.optLong("shopEnd")
            if (shop != null && shop.length() > 0 && end > System.currentTimeMillis()) {
                v.setTextViewText(R.id.w_shop_title, "Boutique · jusqu'à " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(end)))
                v.setTextViewText(R.id.w_shop, (0 until shop.length()).joinToString("\n") { shop.optString(it) })
                v.setViewVisibility(R.id.w_shop_title, View.VISIBLE)
                v.setViewVisibility(R.id.w_shop, View.VISIBLE)
            } else {
                v.setViewVisibility(R.id.w_shop_title, View.GONE)
                v.setViewVisibility(R.id.w_shop, View.GONE)
            }

            val open = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE))
            return v
        }
    }
}
