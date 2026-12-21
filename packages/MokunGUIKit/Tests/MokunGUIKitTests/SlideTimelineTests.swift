import Testing
@testable import MokunGUIKit

struct SlideTimelineTests {
    @Test func entersOnlyAfterTheDelay() {
        #expect(SlideTimeline.enterProgress(after: 0) == 0)
        #expect(SlideTimeline.enterProgress(after: SlideMotionTokens.inDelay) == 0)
        #expect(SlideTimeline.enterProgress(after: SlideTimeline.total) == 1)
        #expect(SlideTimeline.enterProgress(after: SlideTimeline.total + 5) == 1)
    }

    @Test func entryRisesMonotonicallyAndEasesOut() {
        let samples = stride(from: 0.0, through: SlideTimeline.total, by: 0.05).map(SlideTimeline.enterProgress(after:))
        #expect(zip(samples, samples.dropFirst()).allSatisfy { $0 <= $1 })
        // The curve is an ease-out: a quarter of the way in, most of the distance is covered.
        let quarter = SlideTimeline.enterProgress(after: SlideMotionTokens.inDelay + SlideMotionTokens.inDuration / 4)
        #expect(quarter > 0.5)
    }

    @Test func curveEndsAtItsEnds() {
        #expect(abs(SlideTimeline.value(of: SlideMotionTokens.outCurve, at: 0)) < 1e-6)
        #expect(abs(SlideTimeline.value(of: SlideMotionTokens.outCurve, at: 1) - 1) < 1e-6)
    }

    @Test func aLongerLineTakesItsWidthAtOnce() {
        let line = SlideLineGeometry(prefix: 40, leaving: 30, entering: 70, suffix: 20)
        #expect(line.totalWidth(shrink: 0) == 130)
        #expect(line.totalWidth(shrink: 1) == 130)
        // The end starts where the old middle ended and glides to where the new one ends.
        #expect(line.suffixX(glide: 0) == 70)
        #expect(line.suffixX(glide: 1) == 110)
    }

    @Test func aShorterLineHoldsItsWidthThenEasesIn() {
        let line = SlideLineGeometry(prefix: 40, leaving: 70, entering: 30, suffix: 20)
        #expect(line.totalWidth(shrink: 0) == 130)
        #expect(line.totalWidth(shrink: 0.5) == 110)
        #expect(line.totalWidth(shrink: 1) == 90)
        #expect(line.suffixX(glide: 0) == 110)
        #expect(line.suffixX(glide: 1) == 70)
    }
}
