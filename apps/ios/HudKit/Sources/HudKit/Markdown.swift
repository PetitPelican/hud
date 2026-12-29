import Foundation

// Le texte d'un agent découpé en blocs ; le gras, les liens et le code en ligne sont rendus par AttributedString.
public enum Markdown {
    public enum Block: Equatable, Sendable {
        case paragraph(String), heading(Int, String), bullet(String), code(String, String), quote(String)
        /** La première ligne porte les titres des colonnes. */
        case table([[String]])
    }

    public static func blocks(_ text: String) -> [Block] {
        var out: [Block] = []
        var para: [Substring] = []
        var code: (lang: String, lines: [Substring])?
        var table: [[String]]?
        var quote: [Substring] = []
        func flush() {
            if !para.isEmpty { out.append(.paragraph(para.joined(separator: "\n"))) }
            para = []
            if !quote.isEmpty { out.append(.quote(quote.joined(separator: "\n"))) }
            quote = []
        }
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let t = line.drop(while: { $0 == " " })
            if let rows = table {
                if t.contains("|") { table = rows + [cells(t)]; continue }
                out.append(.table(rows))
                table = nil
            }
            // La ligne de tirets sous les titres : ce qui précède était l'en-tête d'un tableau.
            if code == nil, isRule(t), let head = para.last, head.contains("|"), cells(head).count == cells(t).count {
                para.removeLast()
                flush()
                table = [cells(head)]
                continue
            }
            if let open = code {
                if t.hasPrefix("```") { out.append(.code(open.lang, open.lines.joined(separator: "\n"))); code = nil }
                else { code!.lines.append(line) }
                continue
            }
            if t.hasPrefix(">") {
                if quote.isEmpty { flush() }
                quote.append(t.dropFirst().drop(while: { $0 == " " }))
                continue
            }
            if !quote.isEmpty { flush() }
            if t.hasPrefix("```") { flush(); code = (String(t.dropFirst(3)), []) }
            else if t.isEmpty { flush() }
            else if t.hasPrefix("#") {
                flush()
                let level = t.prefix(while: { $0 == "#" }).count
                out.append(.heading(level, String(t.dropFirst(level).drop(while: { $0 == " " }))))
            } else if t.hasPrefix("- ") || t.hasPrefix("* ") { flush(); out.append(.bullet(String(t.dropFirst(2)))) }
            else { para.append(line) }
        }
        // Un bloc de code encore ouvert : la réponse arrive.
        if let open = code { out.append(.code(open.lang, open.lines.joined(separator: "\n"))) }
        if let table { out.append(.table(table)) }
        flush()
        return out
    }

    /// Le texte à coller ailleurs : sans les marques de mise en forme.
    public static func plain(_ text: String) -> String {
        func bare(_ s: String) -> String {
            (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))).map { String($0.characters) } ?? s
        }
        return blocks(text).map { block in
            switch block {
            case .paragraph(let s), .quote(let s), .heading(_, let s): bare(s)
            case .bullet(let s): "• " + bare(s)
            case .code(_, let code): code
            case .table(let rows): rows.map { $0.map(bare).joined(separator: "\t") }.joined(separator: "\n")
            }
        }
        .joined(separator: "\n\n")
    }

    static func isRule(_ line: Substring) -> Bool {
        line.contains("|") && line.contains("-") && line.allSatisfy { "|-: \t\r".contains($0) }
    }

    /// Les cases d'une ligne ; « \\| » et une barre dans du code en ligne ne séparent pas.
    static func cells(_ line: Substring) -> [String] {
        var out = [""], code = false, escaped = false
        for c in line.trimmingCharacters(in: .whitespacesAndNewlines) {
            if escaped {
                out[out.count - 1] += c == "|" ? "|" : "\\" + String(c)
                escaped = false
            } else if c == "\\" { escaped = true }
            else if c == "|", !code { out.append("") }
            else {
                if c == "`" { code.toggle() }
                out[out.count - 1].append(c)
            }
        }
        if escaped { out[out.count - 1] += "\\" }
        out = out.map { $0.trimmingCharacters(in: .whitespaces) }
        if out.count > 1, out.first == "" { out.removeFirst() }
        if out.count > 1, out.last == "" { out.removeLast() }
        return out
    }

    /// Une commande du fil qui peut s'écrire dans un terminal sans partir d'elle-même : une seule ligne,
    /// sans caractère de contrôle. Plusieurs lignes se lanceraient l'une après l'autre dès leur arrivée.
    public static func command(_ lang: String, _ code: String) -> String? {
        guard ["sh", "bash", "zsh", "shell"].contains(lang.trimmingCharacters(in: .whitespaces).lowercased()) else { return nil }
        let line = code.trimmingCharacters(in: .whitespacesAndNewlines)
        return line.isEmpty || line.unicodeScalars.contains(where: { $0.properties.generalCategory == .control || $0.properties.generalCategory == .format || $0 == "\u{2028}" || $0 == "\u{2029}" }) ? nil : line
    }

    /// Un nom de fichier écrit entre accents graves : « src/total.ts », « README.md:12 ».
    public static func file(_ code: String) -> String? {
        guard code.count < 300, !code.contains(where: { $0.isWhitespace || "*{}()<>$;,'\"=|".contains($0) }), !code.contains("://"), !code.hasPrefix("-"), !code.hasPrefix("@") else { return nil }
        let path = code.replacing(#/:\d+(?:[:-]\d+)?$/#, with: "")
        guard let dot = path.lastIndex(of: "."), dot > path.startIndex, path[path.index(before: dot)] != "/" else { return nil }
        let known: Set = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "md", "html", "htm", "css", "scss", "swift", "py", "sh", "sql", "yml", "yaml", "toml", "txt", "csv", "tsv", "png", "jpg", "jpeg", "gif", "webp", "svg", "pdf", "xml", "plist", "kt", "java", "go", "rs", "rb", "php", "c", "h", "cpp", "vue", "log", "ini", "cfg", "conf", "lock"]
        return known.contains(path[path.index(after: dot)...].lowercased()) ? path : nil
    }
}
