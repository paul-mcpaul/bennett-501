import AVFoundation
import os
import Speech

private let log = Logger(subsystem: "bennett501", category: "voice")

/// Push to talk. Listens from open() to close(), told which words to expect,
/// and hands back every guess for what was said, best first.
final class Ears {
    enum Problem: String, Error {
        case blocked      // microphone or speech recognition not allowed
        case unavailable  // recognition can't run right now
        case microphone   // the microphone wouldn't open
        case cancelled    // let go before it opened
    }

    var onWords: (([String]) -> Void)?
    var onLost: (() -> Void)?

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-GB"))
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var guesses: [String] = []
    private var finish: (([String]) -> Void)?
    private var onPhone = true // false once recognition on the phone itself has failed: use Apple's online one
    private var turn = 0 // which hold this is: late news from an earlier one is ignored

    /// Loads recognition ahead of the first hold, if it's already allowed: that can take seconds.
    func warmUp() {
        guard SFSpeechRecognizer.authorizationStatus() == .authorized, let recognizer else { return }
        DispatchQueue.global(qos: .utility).async { _ = recognizer.supportsOnDeviceRecognition }
    }

    /// Asks for permission the first time, then opens the microphone.
    func open(expecting words: [String], done: @escaping (Problem?) -> Void) {
        cancel()
        turn += 1
        let mine = turn
        SFSpeechRecognizer.requestAuthorization { [weak self] speech in
            guard speech == .authorized else { return DispatchQueue.main.async { done(.blocked) } }
            AVAudioSession.sharedInstance().requestRecordPermission { microphone in
                DispatchQueue.main.async {
                    guard microphone else { return done(.blocked) }
                    guard let self, self.turn == mine else { return done(.cancelled) }
                    done(self.begin(mine, words))
                }
            }
        }
    }

    private func begin(_ mine: Int, _ words: [String]) -> Problem? {
        guard let recognizer, recognizer.isAvailable else { return .unavailable }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.contextualStrings = Array(words.prefix(100)) // Apple's limit
        request.requiresOnDeviceRecognition = onPhone && recognizer.supportsOnDeviceRecognition
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .duckOthers])
            try session.setActive(true)
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { throw Problem.microphone }
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
            engine.prepare()
            try engine.start()
        } catch {
            closeMicrophone()
            return .microphone
        }
        self.request = request
        guesses = []
        let opened = Date()
        log.notice("open, \(request.requiresOnDeviceRecognition ? "on the phone" : "online", privacy: .public)")
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.turn == mine else { return }
                if let result {
                    let heard = result.transcriptions.map(\.formattedString).filter { !$0.isEmpty }
                    if !heard.isEmpty {
                        self.guesses = heard
                        self.onWords?(heard)
                    }
                }
                guard error != nil || result?.isFinal == true else { return }
                if let error = error as NSError? {
                    log.error("ended: \(error.domain, privacy: .public) \(error.code) \(error.localizedDescription, privacy: .public)")
                    // The phone can offer its own recognition without having the files for it.
                    if request.requiresOnDeviceRecognition, self.guesses.isEmpty,
                       error.domain == "kLSRErrorDomain" || Date().timeIntervalSince(opened) < 0.5 { self.onPhone = false }
                }
                if self.finish != nil { self.settle() } else { self.lost() }
            }
        }
        return nil
    }

    /// Let go: catches the end of the last word, then waits for the final answer.
    func close(done: @escaping ([String]) -> Void) {
        guard request != nil else { return done([]) }
        finish = done
        let mine = turn
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, self.turn == mine, self.finish != nil else { return }
            self.closeMicrophone()
            self.request?.endAudio()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.turn == mine else { return }
            self.settle()
        }
    }

    /// Stops at once and forgets what was said.
    func cancel() {
        turn += 1
        let waiting = finish
        end()
        waiting?([])
    }

    private func settle() {
        guard let finish else { return }
        let heard = guesses
        turn += 1
        end()
        finish(heard)
    }

    private func lost() {
        turn += 1
        end()
        onLost?()
    }

    private func end() {
        closeMicrophone()
        task?.cancel()
        task = nil
        request = nil
        finish = nil
        guesses = []
    }

    private func closeMicrophone() {
        guard engine.isRunning || request != nil else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        // Back to full-volume playing, for the bing and the caller.
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
    }
}
