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

    // Widget posé : la boutique est lue tout de suite, puis toutes les heures (ShopJob), sans ouvrir l'app.
    override fun onEnabled(ctx: Context) {
        ShopJob.schedule(ctx)
        ShopJob.runNow(ctx)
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
            // Le JS renvoie sa dernière boutique avec chaque rang : ne pas écraser une boutique plus récente lue par ShopJob.
            val old = try { JSONObject(file(ctx).readText()) } catch (_: Exception) { JSONObject() }
            if (old.optLong("shopEnd") > w.optLong("shopEnd")) for (k in arrayOf("shop", "shopEnd", "vp")) w.put(k, old.opt(k))
            // Pareil pour le rang : ShopJob le relit toutes les heures, le JS renvoie le sien (plus ancien) à chaque thème.
            if (old.optLong("rankAt") > w.optLong("rankAt")) for (k in arrayOf("rank", "rr", "rankIcon", "color", "today", "rankAt")) w.put(k, old.opt(k))
            // Icône du rang absente (rang lu par une ancienne version, Carrière pas rouverte) : retrouvée d'après le nom.
            val rank = w.optString("rank")
            if (w.optString("rankIcon").isEmpty() && rank.isNotEmpty()) {
                val icon = if (old.optString("rank") == rank) old.optString("rankIcon") else ""
                w.put("rankIcon", icon.ifEmpty { try { rankIcon(rank, w.optString("lang").ifEmpty { "fr-FR" }) } catch (_: Exception) { "" } })
            }
            val urls = mutableListOf(w.optString("rankIcon"), w.optString("vp"))
            val shop = w.optJSONArray("shop")
            for (i in 0 until (shop?.length() ?: 0)) shop?.optJSONObject(i)?.let { urls += it.optString("image") }
            val keep = urls.filter { it.startsWith("https://") }.map { url ->
                cached(ctx, url).also { f -> if (!f.exists()) try { download(url, f) } catch (_: Exception) { } }
            }.toSet()
            dir(ctx).listFiles()?.forEach { if (it !in keep) it.delete() }
            file(ctx).writeText(w.toString())
            refresh(ctx)
        }

        /** Grande icône du rang « Ascendant 2 » dans le dernier barème de valorant-api (nom comparé sans la casse). */
        private fun rankIcon(name: String, lang: String): String {
            for (l in listOf(lang, "en-US")) {
                val sets = JSONObject(ShopJob.post("https://valorant-api.com/v1/competitivetiers?language=$l", emptyMap(), null)).optJSONArray("data") ?: continue
                val tiers = sets.optJSONObject(sets.length() - 1)?.optJSONArray("tiers") ?: continue
                for (i in 0 until tiers.length()) {
                    val t = tiers.optJSONObject(i) ?: continue
                    if (t.optString("tierName").equals(name, ignoreCase = true))
                        return t.optString("largeIcon").takeIf { it.startsWith("http") } ?: t.optString("smallIcon")
                }
            }
            return ""
        }

        /** Rang et bilan du jour lus par ShopJob (competitiveupdates, dernières classées), app fermée. */
        fun rank(ctx: Context, updates: JSONObject) {
            val matches = updates.optJSONArray("Matches") ?: return
            val w = try { JSONObject(file(ctx).readText()) } catch (_: Exception) { JSONObject() }
            val last = matches.optJSONObject(0)
            val tier = last?.optInt("TierAfterUpdate") ?: 0
            // shortcut: rang de la dernière classée, même d'un acte passé (placement en cours) ; la Carrière fait mieux.
            if (tier > 0) tier(tier, w.optString("lang").ifEmpty { "fr-FR" })?.let { (name, icon) ->
                w.put("rank", name).put("rankIcon", icon).put("rr", last!!.optInt("RankedRatingAfterUpdate"))
            }
            var rr = 0; var win = 0; var loss = 0; var n = 0
            for (i in 0 until matches.length()) {
                val m = matches.optJSONObject(i) ?: continue
                if (m.optLong("MatchStartTime") < midnight()) continue
                val e = m.optInt("RankedRatingEarned")
                rr += e; n++
                if (e > 0) win++ else if (e < 0) loss++ // shortcut: V/D d'après le RR (nul = peu de RR) ; la Carrière envoie les vrais
            }
            store(ctx, w.put("today", JSONObject().put("day", midnight()).put("rr", rr).put("w", win).put("l", loss).put("n", n))
                .put("rankAt", System.currentTimeMillis()).toString())
        }

        private fun midnight() = java.util.Calendar.getInstance().apply {
            set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
        }.timeInMillis

        /** Nom et grande icône du rang n° `tier` dans le dernier barème de valorant-api. */
        private fun tier(tier: Int, lang: String): Pair<String, String>? {
            val sets = JSONObject(ShopJob.post("https://valorant-api.com/v1/competitivetiers?language=$lang", emptyMap(), null)).optJSONArray("data") ?: return null
            val tiers = sets.optJSONObject(sets.length() - 1)?.optJSONArray("tiers") ?: return null
            for (i in 0 until tiers.length()) {
                val t = tiers.optJSONObject(i) ?: continue
                if (t.optInt("tier") == tier) return t.optString("tierName") to (t.optString("largeIcon").takeIf { it.startsWith("http") } ?: t.optString("smallIcon"))
            }
            return null
        }

        fun placed(ctx: Context) =
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, RankWidget::class.java)).isNotEmpty()

        /** Offres du jour lues par ShopJob (app fermée) : niveaux de skin → nom, image, rareté, puis même rendu que le JS. */
        fun shop(ctx: Context, offers: List<Pair<String, Int>>, end: Long) {
            val w = try { JSONObject(file(ctx).readText()) } catch (_: Exception) { JSONObject() }
            val lang = w.optString("lang").ifEmpty { "fr-FR" }
            var cat = catalog(ctx, lang, false)
            if (offers.any { !cat.has(it.first) }) cat = catalog(ctx, lang, true) // nouveau skin : catalogue relu
            val shop = org.json.JSONArray()
            for ((id, price) in offers) {
                val c = cat.optJSONArray(id) ?: continue
                shop.put(JSONObject().put("name", c.optString(0)).put("price", price).put("image", c.optString(1)).put("color", c.optString(2)))
            }
            if (shop.length() == 0) return
            if (w.optString("vp").isEmpty()) w.put("vp", "https://media.valorant-api.com/currencies/85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741/displayicon.png")
            store(ctx, w.put("shop", shop).put("shopEnd", end).toString())
        }

        /** Niveau de skin (minuscules) → [nom, image, couleur de rareté], tiré de valorant-api et gardé (hors du dossier des images). */
        private fun catalog(ctx: Context, lang: String, refresh: Boolean): JSONObject {
            val f = File(ctx.filesDir, "widget-skins.json")
            if (!refresh) try { JSONObject(f.readText()).takeIf { it.optString("lang") == lang }?.let { return it.getJSONObject("levels") } } catch (_: Exception) { }
            val colors = HashMap<String, String>()
            val tiers = JSONObject(ShopJob.post("https://valorant-api.com/v1/contenttiers", emptyMap(), null)).optJSONArray("data")
            for (i in 0 until (tiers?.length() ?: 0)) tiers!!.optJSONObject(i)?.let { t ->
                t.optString("highlightColor").takeIf { it.length >= 6 }?.let { colors[t.optString("uuid")] = "#" + it.take(6) }
            }
            val levels = JSONObject()
            val skins = JSONObject(ShopJob.post("https://valorant-api.com/v1/weapons/skins?language=$lang", emptyMap(), null)).optJSONArray("data")
            for (i in 0 until (skins?.length() ?: 0)) {
                val s = skins!!.optJSONObject(i) ?: continue
                val lv = s.optJSONArray("levels") ?: continue
                // Même image que l'app : 1er niveau, sinon icône du skin, sinon rendu du 1er chroma.
                val img = lv.optJSONObject(0)?.optString("displayIcon")?.takeIf { it.startsWith("http") }
                    ?: s.optString("displayIcon").takeIf { it.startsWith("http") }
                    ?: s.optJSONArray("chromas")?.optJSONObject(0)?.optString("fullRender") ?: ""
                val row = org.json.JSONArray().put(s.optString("displayName")).put(img).put(colors[s.optString("contentTierUuid")] ?: "")
                for (j in 0 until lv.length()) lv.optJSONObject(j)?.let { levels.put(it.optString("uuid").lowercase(), row) }
            }
            f.writeText(JSONObject().put("lang", lang).put("levels", levels).toString())
            return levels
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
            val en = w.optString("lang").startsWith("en")
            val xmas = w.optJSONObject("theme")?.optBoolean("xmas") == true // thème Noël de l'app
            v.setTextViewText(R.id.w_player, (if (xmas) "🎄 " else "") + w.optString("player").ifEmpty { "Valorant" })
            v.setTextViewText(R.id.w_rank, rank.ifEmpty { if (en) "Open your Career" else "Ouvre ta Carrière" })
            // Couleurs du thème de l'app (core.js applyTheme) ; sans thème reçu : Ambre.
            val t = w.optJSONObject("theme") ?: JSONObject()
            val light = t.optBoolean("light")
            val text = color(t.optString("text"), 0xFFE8EAED.toInt())
            val dim = color(t.optString("dim"), 0xFF8C96A3.toInt())
            val accent = color(t.optString("accent"), 0xFFF5A524.toInt())
            v.setInt(R.id.w_bg, "setColorFilter", color(t.optString("bg"), 0xFF0D1218.toInt()))
            v.setInt(R.id.w_bg, "setImageAlpha", 0xF2)
            v.setTextColor(R.id.w_player, dim)
            v.setTextColor(R.id.w_rank, text)
            v.setTextColor(R.id.w_rr, accent)
            v.setInt(R.id.w_rr, "setBackgroundResource", if (light) R.drawable.widget_chip_light else R.drawable.widget_chip)
            v.setTextViewText(R.id.w_rr, "${w.optInt("rr")} RR")
            v.setViewVisibility(R.id.w_rr, if (w.isNull("rr")) View.GONE else View.VISIBLE)
            val icon = bitmap(ctx, w.optString("rankIcon"))
            if (icon != null) v.setImageViewBitmap(R.id.w_rank_icon, icon)
            v.setViewVisibility(R.id.w_rank_icon, if (icon != null) View.VISIBLE else View.GONE)

            if (full) {
                // Bilan du jour (Carrière ou ShopJob) : caché tant qu'aucune classée aujourd'hui. Le JS envoie le jour en heure locale.
                val today = w.optJSONObject("today")
                val played = today != null && today.optLong("day") == midnight() && today.optInt("n") > 0
                v.setViewVisibility(R.id.w_today, if (played) View.VISIBLE else View.GONE)
                if (played) {
                    val rr = today!!.optInt("rr")
                    v.setTextViewText(R.id.w_today, "${if (en) "Today" else "Aujourd'hui"} ${if (rr > 0) "+" else ""}$rr RR · ${today.optInt("w")} ${if (en) "W" else "V"} ${today.optInt("l")} ${if (en) "L" else "D"}")
                    v.setTextColor(R.id.w_today, if (rr > 0) 0xFF3ECF8E.toInt() else if (rr < 0) 0xFFFF5C6C.toInt() else dim)
                }
                // Offres du jour : cachées une fois la boutique tournée (relue par ShopJob toutes les heures, ou par la Boutique).
                val shop = w.optJSONArray("shop")
                val end = w.optLong("shopEnd")
                val live = shop != null && shop.length() > 0 && shop.optJSONObject(0) != null && end > System.currentTimeMillis()
                v.setViewVisibility(R.id.w_shop_box, if (live) View.VISIBLE else View.GONE)
                v.setViewVisibility(R.id.w_shop_none, if (live) View.GONE else View.VISIBLE)
                v.setTextViewText(R.id.w_shop_none, if (en) "The daily shop shows up here by itself (Riot account connected in the app)"
                    else "La boutique du jour arrive ici toute seule (compte Riot connecté dans l'app)")
                v.setTextColor(R.id.w_shop_none, dim)
                v.setTextColor(R.id.w_shop_title, dim)
                if (live) {
                    v.setTextViewText(R.id.w_shop_title, (if (en) "Shop · until " else "Boutique · jusqu'à ") + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(end)))
                    val vp = bitmap(ctx, w.optString("vp"))
                    for (i in SHOP.indices) {
                        val o = shop!!.optJSONObject(i)
                        v.setViewVisibility(SHOP[i], if (o != null) View.VISIBLE else View.INVISIBLE)
                        if (o == null) continue
                        val img = bitmap(ctx, o.optString("image"))
                        if (img != null) v.setImageViewBitmap(SHOP_IMG[i], img) else v.setImageViewResource(SHOP_IMG[i], android.R.color.transparent)
                        v.setTextViewText(SHOP_NAME[i], o.optString("name"))
                        v.setTextColor(SHOP_NAME[i], text)
                        v.setTextColor(SHOP_PRICE[i], accent)
                        v.setInt(SHOP[i], "setBackgroundResource", if (light) R.drawable.widget_cell_light else R.drawable.widget_cell)
                        v.setInt(SHOP_VP[i], "setColorFilter", accent)
                        v.setTextViewText(SHOP_PRICE[i], NumberFormat.getIntegerInstance().format(o.optLong("price")))
                        v.setInt(SHOP_BAR[i], "setBackgroundColor", color(o.optString("color"), 0x33FFFFFF))
                        if (vp != null) v.setImageViewBitmap(SHOP_VP[i], vp)
                        v.setViewVisibility(SHOP_VP[i], if (vp != null) View.VISIBLE else View.GONE)
                    }
                }
            }

            // Appui : rang → Carrière, offres → Boutique (lu par l'action launchTab de NativePlugin).
            fun open(code: Int, tab: String) = PendingIntent.getActivity(ctx, code,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("tab", tab),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            v.setOnClickPendingIntent(R.id.w_root, open(0, "valorant/career"))
            if (full) v.setOnClickPendingIntent(R.id.w_shop_box, open(3, "valorant/store"))
            return v
        }
    }
}
