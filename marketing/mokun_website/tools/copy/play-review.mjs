// The guide for Google Play's reviewers: how to test the Android app, which only works paired with
// Mokun on a computer. Not linked from the site and kept out of search engines; its URL goes into Play
// Console → App content → Sign-in details, next to the test key (never on this page).
// The labels below are the apps' own (computer: SettingsView+Companion.swift, the Tauri settings
// catalog, onboarding; Android: strings_pairing.xml, strings_hosts.xml).
export default {
  title: "Testing the Mokun Android app — Google Play review",
  description: "How to test the Mokun Android app, which pairs with Mokun on a computer.",
  heading: "Testing the Mokun Android app",
  stand: "For the Google Play review team",
  body: `
        <p>
          Mokun Companion for Android is a companion: it shows and continues the chats of
          <strong>Mokun on a computer</strong>, which does the actual work. The phone runs no language model
          of its own, and the app shows nothing until the two are paired. To test it you need the free
          computer app and a model it can use. The steps below take about ten minutes.
        </p>

        <h2>What you need</h2>
        <ul>
          <li>A computer: Windows 10 or 11, a Mac with Apple silicon on macOS 26, or a Linux PC.</li>
          <li>A phone or tablet with Android 12 or later and the Mokun Companion app.</li>
          <li>Both on the same Wi-Fi network.</li>
          <li>The test key from the sign-in details in Play Console, for a cloud model. No account is needed
            anywhere.</li>
        </ul>

        <h2>1. Install Mokun on the computer</h2>
        <ul>
          <li>Open <a href="https://github.com/mokun-app/mokun/releases/latest">the latest release on GitHub</a>
            and download the file for your computer: <code>Mokun-Setup-…-x64.exe</code> for Windows,
            <code>Mokun-….dmg</code> for a Mac, <code>.deb</code> or <code>.rpm</code> for Linux.</li>
          <li>Install and start it.</li>
        </ul>

        <h2>2. Give it a model</h2>
        <ul>
          <li>When you first open the app, it walks you through a short setup. On the step
            <strong>Choose who does the thinking</strong>, click <strong>Add key</strong> next to the provider
            named in the sign-in details, under “In the cloud” (<strong>Show all providers</strong> lists the
            rest). Paste the test key, click <strong>Fetch models</strong>, select the model named there, and
            save.</li>
          <li>Finish the setup. The chat window opens; send any message to check that the model answers.</li>
        </ul>

        <h2>3. Turn on the phone connection on the computer</h2>
        <ul>
          <li>In Mokun on the computer, open <strong>Settings → Companion app</strong>.</li>
          <li>Turn on <strong>Allow companion app</strong>, then <strong>Allow connections from other
            devices</strong>. If the computer’s firewall asks, allow the connection.</li>
          <li>A one-time pairing QR code appears. It works for one phone and expires after five minutes;
            <strong>New code</strong> makes another.</li>
        </ul>

        <h2>4. Pair the phone</h2>
        <ul>
          <li>Open Mokun Companion, tap <strong>Scan pairing code</strong> and scan the code on the computer.
            Android asks for the camera and, on recent versions, for the local network; allow both.</li>
          <li>Without a camera, for example in an emulator: click <strong>Copy pairing link</strong> on the
            computer, then tap <strong>Type the link instead</strong> in the app and paste it.</li>
          <li>Tap <strong>Pair</strong>. The app now shows the chats from your computer.</li>
        </ul>

        <h2>5. Try it</h2>
        <ul>
          <li>Open the menu and the chat from step 2: it shows the same messages as the computer.</li>
          <li>Send a new message from the phone, for example “Write a short packing list for a weekend
            trip”. The answer streams in on the phone and on the computer at the same time.</li>
          <li>Send another one and leave the app while it works. An ongoing notification shows the
            connection to the computer (the app’s only foreground service); another one says when the
            answer is ready.</li>
          <li>Start a new chat, attach a photo, or use dictation (Android asks for the microphone the first
            time).</li>
          <li>If the model asks for permission before an action, the request appears on the phone and can
            be answered there.</li>
        </ul>

        <h2>Reporting an answer</h2>
        <p>
          An answer that is dangerous, offensive or misleading can be reported in the app: press and hold
          the answer and choose <strong>Report answer</strong>. The report goes to the developer only when you press <strong>Send</strong>; the sheet
          says what is in it.
        </p>

        <h2>Privacy and security</h2>
        <ul>
          <li>The phone talks only to the paired computer, over HTTPS with a certificate pinned at pairing.
            Apart from a report you send yourself, nothing goes through our servers; Mokun has no accounts,
            analytics or tracking.</li>
          <li>Chats stay on the computer. With a cloud model, the conversation goes from the computer to that
            provider.</li>
          <li>Privacy policy: <a href="app-privacy.html">mokun.app/app-privacy.html</a>.</li>
        </ul>

        <h2>Contact</h2>
        <p>
          Questions during review: <a href="mailto:hello@mokun.app">hello@mokun.app</a>.
        </p>`
};
