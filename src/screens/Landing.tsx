import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, shared } from './shared';
import AppHeader from '../components/AppHeader';
import { Button } from '../ui';

interface Props {
  /** Enter the app proper — the "Who is this will for?" / saved-wills screen. */
  onStart: () => void;
  /** Open the "Is SortedWill right for you?" page (the full suitability guide). */
  onReadMore: () => void;
  /** Open the account screen from the standing top bar. */
  onAccount: () => void;
}

/**
 * The homepage.
 *
 * Shown only to a visitor with no saved will; a returning user with a draft on
 * the device goes straight to their wills (see App.tsx).
 *
 * Laid out (Dec 2026 redesign, approved by Luke) as five short blocks rather
 * than seven long ones:
 *   1. Hero, with the price card beside it on a wide screen (below it on a
 *      phone), so what it costs is clear before anyone scrolls.
 *   2. A strip of three short reasons to trust it (was "Why SortedWill").
 *   3. How it works: one card, three one-line steps.
 *   4. "Is it right for you?": the four commonest reasons to see a solicitor
 *      instead, and a "Read more" link to the full guide (Suitability.tsx).
 *      The full list lives in guide.tsx and is no longer on the start screen.
 *   5. One closing button, a one-line disclaimer, legal links.
 *
 * Wording rule: nothing here may suggest the finished will can be seen for
 * free. Answering and checking a summary of the answers is free; the will
 * itself is the paid product (£10 download on web, £14.99 print & post).
 *
 * The buttons say "Start a will", not "Start my will": the next screen asks
 * whether the will is for the user or for someone else.
 */

/** Above this width the hero and the price card sit side by side. */
const WIDE = 820;
/** The landing page is wider than the 560px form column the rest of the app uses. */
const LANDING_MAX_WIDTH = 1080;

const TRUST: string[] = [
  'Plain questions, no legal jargon',
  'Checks for the mistakes that quietly make a will fail',
  'Your answers stay on your device',
];

/** Step 3 is platform-aware: the iOS app does not sell the PDF download (Apple IAP rule). */
const STEPS: { title: string; body: string }[] = [
  {
    title: 'Answer the questions',
    body: 'About you, your family, your executors and who inherits.',
  },
  {
    title: 'Check your answers',
    body: 'See a summary of everything you told us, and fix anything we flag.',
  },
  {
    title: 'Get it, sign it',
    body: Platform.OS === 'web'
      ? 'Download it or have it posted, then sign in front of two witnesses.'
      : 'We print it and post it to you, then you sign in front of two witnesses.',
  },
];

/**
 * Short forms of the four commonest NOT_SUITABLE entries in guide.tsx. The
 * full wording, and the other four, are on the Read more page. If guide.tsx
 * drops one of these situations, drop it here too.
 */
const SOLICITOR_INSTEAD: string[] = [
  'You live in Scotland or Northern Ireland, or own property abroad',
  'You own a business, a farm or agricultural land',
  'You want to leave out a spouse, child or dependant',
  'You need a lasting trust or inheritance tax planning',
];

function openLegal(page: 'terms' | 'privacy' | 'refund') {
  const path = `/${page}.html`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(path, '_blank', 'noopener');
    return;
  }
  Linking.openURL(`https://sortedwill.co.uk${path}`).catch(() => {});
}

function PriceCard() {
  return (
    <View style={styles.priceCard}>
      <Text style={styles.priceTitle}>What it costs</Text>
      <View style={styles.priceRow}>
        <Text style={styles.priceLabel}>Answer the questions and check your answers</Text>
        <Text style={styles.priceFree}>Free</Text>
      </View>
      {/* PDF-only download is a paid digital good — offered on the website,
          not in the iOS app (Apple would require In-App Purchase for it).
          Hidden on native so the app never advertises a purchase it won't
          sell; the physical print below is sold via Stripe and exempt. */}
      {Platform.OS === 'web' ? (
        <View style={styles.priceRow}>
          <Text style={styles.priceLabel}>Download your will as a PDF to print and sign</Text>
          <Text style={styles.priceAmount}>£10</Text>
        </View>
      ) : null}
      <View style={[styles.priceRow, styles.priceRowLast]}>
        <Text style={styles.priceLabel}>We print it and post it to you, first class</Text>
        <Text style={styles.priceAmount}>£14.99</Text>
      </View>
      <Text style={styles.priceFoot}>
        One payment, no subscription. A solicitor-drafted will typically costs £150 or more.
      </Text>
    </View>
  );
}

export default function Landing({ onStart, onReadMore, onAccount }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <View style={styles.root}>
      {/* The homepage is the front door, so the wordmark here is already "home"
          — it stays put rather than navigating anywhere. */}
      <AppHeader onLogoPress={() => {}} onAccount={onAccount} maxWidth={LANDING_MAX_WIDTH} />

      <ScrollView contentContainerStyle={[shared.scrollContent, { paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.column}>
          {/* 1. Hero + price */}
          <View style={[styles.hero, wide ? styles.heroWide : null]}>
            <View style={wide ? styles.heroTextWide : null}>
              <Text style={[styles.heroHeading, wide ? styles.heroHeadingWide : null]}>
                Write your will from home, the right way.
              </Text>
              <Text style={styles.heroSub}>
                A proper will for England and Wales, made from a few plain questions. Answering
                them is free. You only pay when you want your finished will.
              </Text>
              <Button
                label="Start a will"
                onPress={onStart}
                style={wide ? styles.heroBtnWide : styles.heroBtn}
              />
              <Text style={[styles.heroNote, wide ? styles.heroNoteWide : null]}>
                About ten minutes. Check your answers before you pay.
              </Text>
            </View>
            <View style={wide ? styles.heroPriceWide : styles.heroPrice}>
              <PriceCard />
            </View>
          </View>

          {/* 2. Trust strip */}
          <View style={[styles.card, styles.trust, wide ? styles.rowWide : null]}>
            {TRUST.map(line => (
              <View key={line} style={[styles.trustItem, wide ? styles.flexCell : null]}>
                <Text style={styles.tick}>✓</Text>
                <Text style={styles.trustText}>{line}</Text>
              </View>
            ))}
          </View>

          {/* 3. How it works */}
          <Text style={styles.sectionTitle}>How it works</Text>
          <View style={[styles.card, wide ? styles.rowWide : null]}>
            {STEPS.map((s, i) => (
              <View
                key={s.title}
                style={[styles.step, wide ? styles.flexCell : null, wide || i === STEPS.length - 1 ? styles.stepLast : null]}
              >
                <View style={styles.stepNum}>
                  <Text style={styles.stepNumText}>{i + 1}</Text>
                </View>
                <View style={styles.stepBody}>
                  <Text style={styles.stepTitle}>{s.title}</Text>
                  <Text style={styles.stepText}>{s.body}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* 4. Is it right for you? */}
          <View style={[styles.card, styles.fitCard]}>
            <Text style={styles.fitTitle}>Is it right for you?</Text>
            <Text style={styles.fitLead}>
              It suits most straightforward estates. See a solicitor instead if, for example:
            </Text>
            <View style={wide ? styles.fitGridWide : null}>
              {SOLICITOR_INSTEAD.map(line => (
                <View key={line} style={[styles.fitItem, wide ? styles.fitItemWide : null]}>
                  <Text style={styles.cross}>✕</Text>
                  <Text style={styles.fitText}>{line}</Text>
                </View>
              ))}
            </View>
            <TouchableOpacity
              onPress={onReadMore}
              accessibilityRole="link"
              style={styles.readMore}
            >
              <Text style={styles.readMoreText}>Read more about who it suits →</Text>
            </TouchableOpacity>
          </View>

          {/* 5. Close */}
          <View style={styles.close}>
            <Button label="Start a will" onPress={onStart} style={styles.closeBtn} />
            <Text style={styles.disclaimer}>
              SortedWill makes single wills under the law of England and Wales from the answers
              you give. It is not legal advice.
            </Text>
            <View style={styles.legalRow}>
              <TouchableOpacity onPress={() => openLegal('terms')}>
                <Text style={styles.legalLink}>Terms</Text>
              </TouchableOpacity>
              <Text style={styles.legalDot}>·</Text>
              <TouchableOpacity onPress={() => openLegal('privacy')}>
                <Text style={styles.legalLink}>Privacy</Text>
              </TouchableOpacity>
              <Text style={styles.legalDot}>·</Text>
              <TouchableOpacity onPress={() => openLegal('refund')}>
                <Text style={styles.legalLink}>Refunds</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.background,
  },
  column: {
    width: '100%',
    maxWidth: LANDING_MAX_WIDTH,
    alignSelf: 'center',
  },
  hero: {
    marginTop: 8,
  },
  heroWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 40,
    marginTop: 32,
    marginBottom: 8,
  },
  heroTextWide: {
    flex: 1.2,
  },
  heroPrice: {
    marginTop: 24,
  },
  heroPriceWide: {
    flex: 1,
  },
  heroHeading: {
    fontSize: 27,
    fontWeight: '800',
    color: C.text,
    lineHeight: 34,
  },
  heroHeadingWide: {
    fontSize: 40,
    lineHeight: 46,
  },
  heroSub: {
    fontSize: 15,
    color: C.textLight,
    lineHeight: 22,
    marginTop: 10,
    marginBottom: 18,
  },
  heroBtn: {},
  heroBtnWide: {
    alignSelf: 'flex-start',
    paddingHorizontal: 32,
  },
  heroNote: {
    fontSize: 12.5,
    color: C.textLight,
    textAlign: 'center',
    marginTop: 10,
  },
  heroNoteWide: {
    textAlign: 'left',
  },
  card: {
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 16,
  },
  rowWide: {
    flexDirection: 'row',
    gap: 28,
  },
  flexCell: {
    flex: 1,
  },
  trust: {
    marginTop: 24,
    paddingVertical: 12,
  },
  trustItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 4,
  },
  tick: {
    width: 22,
    fontSize: 14,
    fontWeight: '700',
    color: C.success,
    lineHeight: 20,
  },
  trustText: {
    flex: 1,
    fontSize: 14,
    color: C.text,
    lineHeight: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: C.text,
    marginTop: 32,
    marginBottom: 12,
  },
  step: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  stepLast: {
    marginBottom: 0,
  },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepNumText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  stepBody: {
    flex: 1,
    paddingTop: 2,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
    marginBottom: 3,
  },
  stepText: {
    fontSize: 13.5,
    color: C.textLight,
    lineHeight: 20,
  },
  fitCard: {
    marginTop: 32,
  },
  fitTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: C.text,
    marginBottom: 6,
  },
  fitLead: {
    fontSize: 13.5,
    color: C.textLight,
    lineHeight: 20,
    marginBottom: 10,
  },
  fitGridWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 24,
  },
  fitItem: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  fitItemWide: {
    flexBasis: 220,
    flexGrow: 1,
    flexShrink: 1,
  },
  cross: {
    width: 20,
    fontSize: 13,
    fontWeight: '700',
    color: C.danger,
    lineHeight: 20,
  },
  fitText: {
    flex: 1,
    fontSize: 14,
    color: C.text,
    lineHeight: 20,
  },
  readMore: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
  },
  readMoreText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.primary,
  },
  close: {
    marginTop: 32,
    alignItems: 'center',
  },
  closeBtn: {
    paddingHorizontal: 32,
  },
  disclaimer: {
    fontSize: 12,
    color: C.textLight,
    lineHeight: 18,
    marginTop: 16,
    textAlign: 'center',
    maxWidth: 620,
  },
  priceCard: {
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
  },
  priceTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
    marginBottom: 2,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.hairline,
    gap: 12,
  },
  priceRowLast: {
    borderBottomWidth: 0,
  },
  priceLabel: {
    flex: 1,
    fontSize: 14,
    color: C.text,
    lineHeight: 19,
  },
  priceAmount: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
  },
  priceFree: {
    fontSize: 16,
    fontWeight: '700',
    color: C.success,
  },
  priceFoot: {
    fontSize: 12,
    color: C.textLight,
    lineHeight: 18,
    marginTop: 4,
  },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 16,
    gap: 8,
  },
  legalLink: {
    fontSize: 13,
    color: C.primary,
    fontWeight: '600',
    paddingVertical: 8,
  },
  legalDot: {
    fontSize: 13,
    color: C.textLight,
  },
});
