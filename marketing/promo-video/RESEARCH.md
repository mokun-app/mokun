# Launch video: research notes (December 2026)

These notes are what the cut is built on. Source quality varies. Platform spec pages and the
Netflix and EBU documents are primary sources. Most of the length and hook figures come from
vendor blogs. Where no source could be found, the note says so and the rule is marked
**heuristic**.

## Length

- Wistia measured more than 13 M videos. Videos under one minute average 52 % engagement,
  product videos 50 %. Its advice for social promos and home or product pages is under one
  minute [1].
- No source gives completion data per platform for X, LinkedIn or Reddit. For Reddit, third-party
  guides suggest 5–60 s [8].
- YouTube Shorts accepts square and vertical uploads up to 3 min. A 16:9 upload is a normal
  video, not a Short [5].
- **Decision:** a 39 s main cut, and a 26 s vertical cut built from the same scenes.

## Hook (first 2–3 s)

- Meta's rule: a video must make sense without sound. Vendor blogs add that the subject has to
  be visible within about 3 s [13].
- Short dev-tool launches open on motion: dark crops of the real UI (Raycast, 0:39), a prompt
  being typed (Pixel 9 Pro), or flat animation with a cursor (Figma Motion). Longer demos open
  on a founder or presenter (Warp 2.0, Linear) [10]. "Introducing Claude Code" opens with two
  presenters, then shows one real task from reading the code to the commit [11].
- **Decision:** no logo slate and no talking head. Frame one already moves: paper is falling,
  and the line "Hand it the pile." appears within 0.5 s.

## Structure and pacing

- No citable data on cuts per minute was found. **Heuristic:** a 30–45 s cut holds 5–7 scenes of
  4–7 s each, one idea per scene.
- Show an outcome, not a menu tour. The strongest demos run one real task end to end [11].
- **Decision:** seven scenes of 3.6–6.6 s. Each has one ask, one real screen and one line. Cuts
  land on the 0.6 s beat (100 BPM).

## On-screen text

- Netflix English subtitles allow 42 characters per line, at most 2 lines and 20 characters a
  second [3]. That is roughly 2.5–3 words a second, so a 5-word card needs at least 2 s.
- Safe zones for 9:16 come from vendor measurements [9]:
  - a cross-platform safe area of about 900 × 1400 px;
  - Reels covers about 210 px at the top and 310 px at the bottom;
  - Shorts covers about the bottom 300 px;
  - keep about 120 px clear on the right.
- **Heuristic:** headlines at 7–10 % of the frame height, supporting text at 4 % or more.
  16:9 keeps a 5 % margin on every side.
- **Decision:**
  - Headlines are 100–156 px on 1080 (9–14 %) and each holds at least 2.5 s.
  - The typed asks are 48 px (4.4 %).
  - Wide text keeps 120 px from the sides and 72 px from the top and bottom.
  - Tall text stays below 220 px from the top and above 330 px from the bottom.
  - Every word on screen holds at least 2 s, and every line in the cut holds longer than its
    reading time.

## Silent autoplay

- Verizon Media and Publicis surveyed 5,616 US adults [2]:
  - 69 % watch with the sound off in public, 25 % in private;
  - 80 % are more likely to finish a video that has captions.
- The widely repeated "85 % watch muted" could not be traced to a primary source.
- **Decision:** no voice-over. Every claim is burned-in text, so the cut needs no caption file
  and works muted. Sound is a layer on top.

## Specs per platform

- **X** [7]: 16:9 or 1:1; at most 60 fps; video at least 5 Mbps; AAC-LC audio at least 128 kbps.
- **LinkedIn** [6]: MP4 at 16:9 up to 1920 × 1080, or 1:1 up to 1920 × 1920; 3 s–30 min;
  30 fps recommended.
- **Reddit** (third-party only) [8]: 1:1, 4:5 or 16:9; at most 30 fps; at most 1 GB.
- **YouTube** [4]: H.264 High, 4:2:0, BT.709, the moov atom at the front (faststart),
  8 Mbps for 1080p30, AAC-LC 48 kHz.
- **Decision:** H.264 High, yuv420p, BT.709 tags, faststart, 30 fps, AAC 256 kbps at 48 kHz.
  The files come out at about 2 Mbps (CRF 17: flat colour compresses well), well under every
  cap. For a 5 Mbps floor, raise the bitrate.

## Music and loudness

- YouTube publishes no LUFS target. −14 LUFS integrated is the common convention, and YouTube
  only turns loud audio down [14].
- EBU R128 sets −23 LUFS and −1 dBTP for broadcast [12].
- **Decision:** two-pass `loudnorm` to −14 LUFS integrated and −2 dBTP (AAC raises the peak by up
  to 1 dB). The music stays low, and the sound cues are tied to things on screen: paper
  landing, prints landing, keys.

## End card

- No source found. **Heuristic:** hold it 2–3 s or longer, with one name, one URL and one line.
- **Decision:** a hold of more than 4 s, with these in order:
  - the cup;
  - the wordmark;
  - the motto "One AI workspace." with "Made for local models. Works with any model.";
  - `mokun.app`;
  - "Free and open source" and the platforms.
    The last frame is exported as a poster.

## Examples, what to take from each and what not

- **Raycast** (0:39): real UI in tight crops, no presenter. Take the crop. Leave out the dark
  glass.
- **Linear**: dense, calm, its own type system. Take the restraint. Leave out the 4-minute
  length.
- **Figma Motion**: flat graphics with motion that explains. Take the idea that motion carries
  meaning.
- **Claude Code** and **Warp**: one real task proves the product. Take the idea of one real
  task per mode, with the result on screen.
- **Cursor, Arc, Zed**: no verifiable primary video found; not used.

## Sources

1. https://wistia.com/blog/optimal-video-length
2. https://www.streamingmedia.com/Articles/News/Online-Video-News/80-of-Video-Caption-Users-Arent-Hearing-Impaired-Finds-Verizon-131860.aspx
3. https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977
4. https://support.google.com/youtube/answer/1722171
5. https://support.google.com/youtube/answer/15424877
6. https://business.linkedin.com/advertise/ads/sponsored-content/video-ads/specs
7. https://docs.x.com/x-api/media/quickstart/best-practices
8. https://quickframe.com/blog/reddit-video-ad-specs/
9. https://www.tella.com/docs/help/editing/social-safe-zones
10. https://www.moonb.io/blog/product-launch-video
11. https://videohighlight.com/v/AJpK3YTTKZ4
12. https://tech.ebu.ch/docs/r/r128v4_0.pdf and https://tech.ebu.ch/docs/r/r128s1.pdf
13. https://www.searchenginejournal.com/facebooks-11-tips-for-better-video-ads/416559/
14. https://productionadvice.co.uk/youtube-loudness/
