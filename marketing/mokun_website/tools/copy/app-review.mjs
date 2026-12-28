// The guide for Apple's App Review team: how to test the iPhone app, which only works paired with
// Mokun on a Mac. Not linked from the site and kept out of search engines; its URL goes into App
// Store Connect → App Review Information → Notes, next to the test key (never on this page).
// The labels below are the apps' own (Mac: SettingsView+Companion.swift, Onboarding;
// iPhone: HostListView.swift, Info.plist usage strings).
export default {
  title: "Testing the Mokun iPhone app — App Review",
  description: "How to test the Mokun iPhone app, which pairs with Mokun on a Mac.",
  heading: "Testing the Mokun iPhone app",
  stand: "For Apple’s App Review team",
  body: `
        <p>
          The Mokun iPhone app is a companion: it shows and continues the chats of
          <strong>Mokun on a Mac</strong>, which does the actual work. The phone runs no language model of its own.
          To test it you need the free Mac app and a model it can use. The steps below take about ten
          minutes.
        </p>

        <h2>What you need</h2>
        <ul>
          <li>A Mac with Apple silicon on macOS 26.</li>
          <li>An iPhone on iOS 26 with the Mokun app.</li>
          <li>Both on the same Wi-Fi network.</li>
          <li>The test key from the App Review notes, for a cloud model. No account is needed anywhere.</li>
        </ul>

        <h2>1. Install Mokun on the Mac</h2>
        <ul>
          <li>Download the disk image (<code>Mokun-….dmg</code>) from
            <a href="https://github.com/mokun-app/mokun/releases/latest">the latest release on GitHub</a>.</li>
          <li>Open it, drag <strong>Mokun</strong> into Applications and start it.</li>
        </ul>

        <h2>2. Give it a model</h2>
        <ul>
          <li>When you first open the app, it walks you through a short setup. On the step
            <strong>Choose who does the thinking</strong>, click <strong>Add key</strong> next to the provider
            named in the review notes, under “In the cloud” (<strong>Show all providers</strong> lists the
            rest). Paste the test key, click <strong>Fetch models</strong>, select the model named in the notes,
            and save.</li>
          <li>Finish the setup. The chat window opens; send any message to check that the model answers.</li>
        </ul>

        <h2>3. Turn on the iPhone connection on the Mac</h2>
        <ul>
          <li>Open <strong>Mokun → Settings → Companion app</strong> (“iOS Companion” up to version 1.6).</li>
          <li>Turn on <strong>Allow companion app</strong> (“Allow iOS companion” up to version 1.6), then <strong>Allow connections from other
            devices</strong>.</li>
          <li>A one-time pairing QR code appears. It works for one phone and expires after five minutes;
            <strong>New code</strong> makes another.</li>
        </ul>

        <h2>4. Pair the iPhone</h2>
        <ul>
          <li>Open Mokun on the iPhone and tap <strong>+</strong> (Add computer) at the top, then
            <strong>Scan pairing QR</strong>, and scan the code on the Mac.</li>
          <li>iOS asks for the camera (to scan the code) and for the local network (to reach the Mac);
            allow both.</li>
          <li>Tap <strong>Pair</strong>. The Mac now appears in the app.</li>
        </ul>

        <h2>5. Try it</h2>
        <ul>
          <li>Open the chat from step 2: it shows the same messages as the Mac.</li>
          <li>Send a new message from the phone, for example “Write a short packing list for a weekend
            trip”. The answer streams in on the phone and on the Mac at the same time.</li>
          <li>Start a new chat, attach a photo, or use dictation (iOS asks for the microphone and speech
            recognition the first time).</li>
          <li>If the model asks for permission before an action, the request appears on the phone and can
            be answered there.</li>
        </ul>

        <h2>Privacy and security</h2>
        <ul>
          <li>The phone talks only to the paired Mac, over HTTPS with a certificate pinned at pairing. Nothing
            goes through our servers; Mokun has no accounts, analytics or tracking.</li>
          <li>Chats stay on the Mac. With a cloud model, the conversation goes from the Mac to that provider.</li>
          <li>Privacy policy: <a href="app-privacy.html">mokun.app/app-privacy.html</a>.</li>
        </ul>

        <h2>Contact</h2>
        <p>
          Questions during review: <a href="mailto:hello@mokun.app">hello@mokun.app</a>.
        </p>`
};
