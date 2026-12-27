import AppIntents
import SwiftUI
import WidgetKit

// Widget iPhone de Track Anything (iOS 17+) : rang Valorant (icône, nom, RR, bilan du jour) et offres du jour, aux couleurs
// du thème de l'app. L'IPA est re-signée à l'installation : un App Group (dossier partagé app ↔ widget) n'y survit pas
// toujours. Le widget relit donc au relais Cloudflare (discord-relay, /widget) ce que l'app y envoie (core.js widgetSet),
// avec le code affiché dans Réglages › Widget iPhone. Ajouté au projet Xcode par .github/workflows/ios.yml.

private let relay = "https://manage-everything-discord.manageeverything.workers.dev/widget?code="

/// Pas encore de données de l'app (langue inconnue) : langue du téléphone.
private let phoneEN = !(Locale.preferredLanguages.first ?? "fr").hasPrefix("fr")

struct CodeIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Track Anything"
    static var description = IntentDescription("Ton rang Valorant et ta boutique du jour. / Your Valorant rank and daily shop.")
    @Parameter(title: "Code (Réglages › Widget iPhone / Settings › iPhone widget)") var code: String?
}

struct Offer {
    let name: String
    let price: Int
    let image: UIImage?
    let color: Color?
}

struct Payload {
    var rank = ""
    var rr: Int?
    var rankIcon: UIImage?
    var todayRR = 0, wins = 0, losses = 0, played = 0
    var offers: [Offer] = []
    var shopEnd = Date.distantPast
    var vp: UIImage?
    var bg = Color(red: 0.05, green: 0.07, blue: 0.09)
    var text = Color(red: 0.91, green: 0.92, blue: 0.93)
    var dim = Color(red: 0.55, green: 0.59, blue: 0.64)
    var accent = Color(red: 0.96, green: 0.65, blue: 0.14)
    var light = false
    var xmas = false
    var en = phoneEN

    static var sample: Payload {
        var p = Payload()
        p.rank = "Ascendant 2"
        p.rr = 47
        p.todayRR = 23; p.wins = 3; p.losses = 1; p.played = 4
        return p
    }
}

enum LoadState { case ok, noCode, unknown, offline }

struct Entry: TimelineEntry {
    let date: Date
    let data: Payload?
    let state: LoadState
}

extension Color {
    init?(hex: Any?) {
        guard let s = hex as? String else { return nil }
        let h = s.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard h.count >= 6, let v = UInt64(h.prefix(6), radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
    }
}

/// Image téléchargée puis réduite (mémoire des widgets limitée).
private func image(_ url: String?) async -> UIImage? {
    guard let url, url.hasPrefix("https://"), let u = URL(string: url),
          let res = try? await URLSession.shared.data(from: u), let img = UIImage(data: res.0) else { return nil }
    let k = min(1, 200 / max(img.size.width, img.size.height, 1))
    return k < 1 ? img.preparingThumbnail(of: CGSize(width: img.size.width * k, height: img.size.height * k)) ?? img : img
}

private func number(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }

private func parse(_ d: Data) async -> Payload {
    let j = ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any]) ?? [:]
    var p = Payload()
    if let lang = j["lang"] as? String { p.en = lang.hasPrefix("en") }
    p.rank = j["rank"] as? String ?? ""
    p.rr = number(j["rr"]).map { Int($0) }
    // Bilan du jour : seulement s'il date d'aujourd'hui (minuit local, en ms comme le JS).
    if let t = j["today"] as? [String: Any], let day = number(t["day"]),
       abs(day - Calendar.current.startOfDay(for: Date()).timeIntervalSince1970 * 1000) < 60_000 {
        p.todayRR = Int(number(t["rr"]) ?? 0); p.wins = Int(number(t["w"]) ?? 0)
        p.losses = Int(number(t["l"]) ?? 0); p.played = Int(number(t["n"]) ?? 0)
    }
    if let t = j["theme"] as? [String: Any] {
        p.bg = Color(hex: t["bg"]) ?? p.bg
        p.text = Color(hex: t["text"]) ?? p.text
        p.dim = Color(hex: t["dim"]) ?? p.dim
        p.accent = Color(hex: t["accent"]) ?? p.accent
        p.light = t["light"] as? Bool ?? false
        p.xmas = t["xmas"] as? Bool ?? false
    }
    p.shopEnd = Date(timeIntervalSince1970: (number(j["shopEnd"]) ?? 0) / 1000)
    let shop = Array(((j["shop"] as? [[String: Any]]) ?? []).prefix(4))
    let urls = shop.map { $0["image"] as? String ?? "" }
    async let icon = image(j["rankIcon"] as? String)
    async let vp = image(j["vp"] as? String)
    let imgs = await withTaskGroup(of: (Int, UIImage?).self) { g -> [Int: UIImage] in
        for (i, u) in urls.enumerated() { g.addTask { (i, await image(u)) } }
        var out: [Int: UIImage] = [:]
        for await (i, img) in g { out[i] = img }
        return out
    }
    p.offers = shop.enumerated().map { i, o in
        Offer(name: o["name"] as? String ?? "", price: Int(number(o["price"]) ?? 0), image: imgs[i], color: Color(hex: o["color"]))
    }
    p.rankIcon = await icon
    p.vp = await vp
    return p
}

/// Données du relais ; hors ligne : la dernière copie gardée par le widget.
private func load(_ code: String?) async -> (Payload?, LoadState) {
    let c = (code ?? "").uppercased().filter { $0.isLetter || $0.isNumber }
    guard c.count == 10, let url = URL(string: relay + c) else { return (nil, .noCode) }
    let key = "last-" + c
    do {
        let (d, r) = try await URLSession.shared.data(from: url)
        if (r as? HTTPURLResponse)?.statusCode == 404 { return (nil, .unknown) }
        UserDefaults.standard.set(d, forKey: key)
        return (await parse(d), .ok)
    } catch {
        if let d = UserDefaults.standard.data(forKey: key) { return (await parse(d), .ok) }
        return (nil, .offline)
    }
}

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), data: .sample, state: .ok) }

    func snapshot(for configuration: CodeIntent, in context: Context) async -> Entry {
        if context.isPreview { return placeholder(in: context) }
        let (d, s) = await load(configuration.code)
        return Entry(date: Date(), data: d, state: s)
    }

    func timeline(for configuration: CodeIntent, in context: Context) async -> Timeline<Entry> {
        let (d, s) = await load(configuration.code)
        var entries = [Entry(date: Date(), data: d, state: s)]
        // Fin de la boutique du jour : nouvelle entrée, les offres s'effacent à l'heure.
        if let d, d.shopEnd > Date() { entries.append(Entry(date: d.shopEnd, data: d, state: s)) }
        return Timeline(entries: entries, policy: .after(Date().addingTimeInterval(30 * 60)))
    }
}

struct WidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        let p = entry.data ?? Payload()
        // Appui : widget pas relié → Réglages › Widget iPhone de l'app ; sinon Carrière (offres : Boutique, voir cell).
        content(p).containerBackground(for: .widget) { background(p) }
            .widgetURL(URL(string: entry.data == nil ? "trackanything://settings/widget" : "trackanything://valorant/career"))
    }

    @ViewBuilder private func content(_ p: Payload) -> some View {
        if entry.data == nil {
            Text(message).font(.caption).foregroundColor(p.dim).multilineTextAlignment(.center)
        } else if family == .accessoryRectangular {
            VStack(alignment: .leading, spacing: 1) {
                Text(p.rank.isEmpty ? "Valorant" : p.rank).font(.headline).lineLimit(1)
                if let rr = p.rr { Text("\(rr) RR").font(.caption) }
                if p.played > 0 { Text(today(p)).font(.caption2).lineLimit(1) }
            }.frame(maxWidth: .infinity, alignment: .leading)
        } else if family == .systemSmall {
            VStack(alignment: .leading, spacing: 6) {
                if let i = p.rankIcon { Image(uiImage: i).resizable().scaledToFit().frame(width: 52, height: 52) }
                Spacer(minLength: 0)
                rankText(p, size: 17)
                if p.played > 0 { todayText(p) }
            }.frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    if let i = p.rankIcon { Image(uiImage: i).resizable().scaledToFit().frame(width: 40, height: 40) }
                    VStack(alignment: .leading, spacing: 1) {
                        rankText(p, size: 17)
                        if p.played > 0 { todayText(p) }
                    }
                    Spacer(minLength: 0)
                }
                if p.offers.isEmpty || entry.date >= p.shopEnd {
                    Text(p.en ? "Open the Shop in the app to see your daily offers" : "Ouvre la Boutique dans l'app pour voir tes offres du jour").font(.caption2).foregroundColor(p.dim)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    Link(destination: URL(string: "trackanything://valorant/store")!) {
                        HStack(spacing: 5) { ForEach(Array(p.offers.enumerated()), id: \.offset) { cell($0.element, p) } }
                    }
                }
            }
        }
    }

    private var message: String {
        switch entry.state {
        case .noCode: return phoneEN ? "Tap here to link your widget to your account" : "Touche ici pour relier ton widget à ton compte"
        case .unknown: return phoneEN ? "Code not recognized: tap here to check it" : "Code pas reconnu : touche ici pour le vérifier"
        default: return phoneEN ? "Offline: retrying in 30 min" : "Hors ligne : réessai dans 30 min"
        }
    }

    private func today(_ p: Payload) -> String {
        "\(p.en ? "Today" : "Aujourd'hui") \(p.todayRR > 0 ? "+" : "")\(p.todayRR) RR · \(p.wins) \(p.en ? "W" : "V") \(p.losses) \(p.en ? "L" : "D")"
    }

    private func todayText(_ p: Payload) -> some View {
        Text(today(p)).font(.system(size: 11, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8)
            .foregroundColor(p.todayRR > 0 ? Color(red: 0.24, green: 0.81, blue: 0.56) : p.todayRR < 0 ? Color(red: 1, green: 0.36, blue: 0.42) : p.dim)
    }

    private func rankText(_ p: Payload, size: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(p.xmas ? "🎄 Valorant" : "Valorant").font(.system(size: 11)).foregroundColor(p.dim)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(p.rank.isEmpty ? (p.en ? "Open your Career" : "Ouvre ta Carrière") : p.rank).font(.system(size: size, weight: .bold)).foregroundColor(p.text)
                    .lineLimit(1).minimumScaleFactor(0.7)
                if let rr = p.rr { Text("\(rr) RR").font(.system(size: 12, weight: .bold)).foregroundColor(p.accent) }
            }
        }
    }

    private func cell(_ o: Offer, _ p: Payload) -> some View {
        VStack(spacing: 2) {
            if let i = o.image { Image(uiImage: i).resizable().scaledToFit().frame(maxWidth: .infinity, maxHeight: .infinity) }
            else { Spacer(minLength: 0) }
            Text(o.name).font(.system(size: 9)).foregroundColor(p.text).lineLimit(1)
            HStack(spacing: 2) {
                if let vp = p.vp { Image(uiImage: vp).renderingMode(.template).resizable().scaledToFit().frame(width: 9, height: 9).foregroundColor(p.accent) }
                Text(o.price.formatted()).font(.system(size: 10, weight: .bold)).foregroundColor(p.accent)
            }
        }
        .padding(.horizontal, 4).padding(.top, 4).padding(.bottom, 5)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(p.light ? Color.black.opacity(0.05) : Color.white.opacity(0.07))
        .overlay(alignment: .bottom) { (o.color ?? .clear).frame(height: 2) }
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    /// Fond du thème ; thème Noël : quelques flocons fixes.
    @ViewBuilder private func background(_ p: Payload) -> some View {
        ZStack {
            p.bg
            if p.xmas {
                Canvas { ctx, size in
                    let dots: [(CGFloat, CGFloat, CGFloat)] = [(0.08, 0.15, 2), (0.3, 0.06, 1.5), (0.55, 0.2, 2.2), (0.8, 0.1, 1.6), (0.93, 0.32, 2),
                                                              (0.18, 0.55, 1.4), (0.68, 0.48, 1.8), (0.42, 0.88, 2), (0.88, 0.8, 1.5), (0.05, 0.9, 1.8)]
                    for (x, y, r) in dots {
                        ctx.fill(Path(ellipseIn: CGRect(x: x * size.width - r, y: y * size.height - r, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.55)))
                    }
                }
            }
        }
    }
}

@main
struct TrackAnythingWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "rank", intent: CodeIntent.self, provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName("Track Anything")
            .description(phoneEN ? "Your Valorant rank and daily shop." : "Ton rang Valorant et ta boutique du jour.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}
