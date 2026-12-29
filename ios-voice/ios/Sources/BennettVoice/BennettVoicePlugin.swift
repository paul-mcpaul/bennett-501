import AVFoundation
import Capacitor
import UIKit

/// What the web app can ask the iPhone to do. The other side is src/native.js.
@objc(BennettVoicePlugin)
public class BennettVoicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BennettVoicePlugin"
    public let jsName = "BennettVoice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "listen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "voices", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "vibrate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "awake", returnType: CAPPluginReturnPromise)
    ]

    private let ears = Ears()
    private let mouth = AVSpeechSynthesizer()

    override public func load() {
        ears.onWords = { [weak self] texts in self?.notifyListeners("words", data: ["texts": texts]) }
        ears.warmUp()
        ears.onLost = { [weak self] in self?.notifyListeners("lost", data: [:]) }
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        // A new voice downloaded in Settings shows up without restarting the app.
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("voices", data: [:])
        }
    }

    @objc func listen(_ call: CAPPluginCall) {
        let words = call.getArray("words", String.self) ?? []
        DispatchQueue.main.async {
            self.mouth.stopSpeaking(at: .immediate)
            self.ears.open(expecting: words) { problem in
                if let problem { call.reject(problem.rawValue, problem.rawValue) } else { call.resolve() }
            }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.ears.close { call.resolve(["texts": $0]) } }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.ears.cancel(); call.resolve() }
    }

    @objc func voices(_ call: CAPPluginCall) {
        let quality: [AVSpeechSynthesisVoiceQuality: String] = [.enhanced: "enhanced", .premium: "premium"]
        call.resolve(["voices": AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }.map {
            ["name": $0.name, "lang": $0.language, "voiceURI": $0.identifier, "quality": quality[$0.quality] ?? "default"]
        }])
    }

    @objc func say(_ call: CAPPluginCall) {
        let words = AVSpeechUtterance(string: call.getString("text") ?? "")
        words.voice = call.getString("voice").flatMap(AVSpeechSynthesisVoice.init(identifier:)) ?? AVSpeechSynthesisVoice(language: "en-GB")
        words.rate = AVSpeechUtteranceDefaultSpeechRate * (call.getFloat("rate") ?? 1)
        DispatchQueue.main.async {
            self.mouth.stopSpeaking(at: .immediate)
            self.mouth.speak(words)
            call.resolve()
        }
    }

    @objc func hush(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.mouth.stopSpeaking(at: .immediate); call.resolve() }
    }

    @objc func vibrate(_ call: CAPPluginCall) {
        let kind = call.getString("kind")
        DispatchQueue.main.async {
            switch kind {
            case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
            case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            }
            call.resolve()
        }
    }

    @objc func awake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; call.resolve() }
    }
}
