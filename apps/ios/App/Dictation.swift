// La dictée : la voix devient du texte sur l'iPhone quand il sait le faire seul.
import AVFoundation
import Speech

@MainActor @Observable
final class Dictation {
    var listening = false
    /** Le volume des derniers instants, de 0 à 1 : l'onde à l'écran. */
    var levels: [CGFloat] = []
    @ObservationIgnored private var said = ""
    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var task: SFSpeechRecognitionTask?

    /// Rend la raison quand la dictée ne peut pas commencer.
    func start() async -> String? {
        guard await Self.allowed() else { return "Autorise le micro et la reconnaissance vocale dans les réglages de l'iPhone." }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "fr_FR")), recognizer.isAvailable else { return "La dictée n'est pas disponible sur cet appareil." }
        said = ""
        levels = []
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        do {
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audio.setActive(true, options: .notifyOthersOnDeactivation)
            try Self.tap(engine, into: request) { [weak self] level in
                Task { @MainActor in
                    guard let self, self.listening else { return }
                    self.levels = Array((self.levels + [level]).suffix(48))
                }
            }
        } catch {
            stop()
            return "Le micro ne répond pas."
        }
        self.request = request
        task = Self.recognize(recognizer, request) { [weak self] heard in
            Task { @MainActor in self?.said = heard }
        }
        listening = true
        return nil
    }

    /// Arrête l'écoute et rend ce qui a été entendu.
    @discardableResult
    func stop() -> String {
        if engine.isRunning {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
        listening = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        return said
    }

    // Ces trois-là rappellent depuis leurs propres files : hors du fil principal.
    nonisolated private static func allowed() async -> Bool {
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
        let mic = await AVAudioApplication.requestRecordPermission()
        return speech && mic
    }

    nonisolated private static func tap(_ engine: AVAudioEngine, into request: SFSpeechAudioBufferRecognitionRequest, level: @escaping @Sendable (CGFloat) -> Void) throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw CocoaError(.featureUnsupported) }
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in
            request.append(buffer)
            guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
            var sum: Float = 0
            for i in 0..<Int(buffer.frameLength) { sum += samples[i] * samples[i] }
            level(CGFloat(min(1, (sum / Float(buffer.frameLength)).squareRoot() * 12)))
        }
        engine.prepare()
        try engine.start()
    }

    nonisolated private static func recognize(_ recognizer: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest, heard: @escaping @Sendable (String) -> Void) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, _ in
            if let text = result?.bestTranscription.formattedString { heard(text) }
        }
    }
}
