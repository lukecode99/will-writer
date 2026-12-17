import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, shared, CONTENT_MAX_WIDTH } from './shared';
import { SuitabilityLists } from './guide';
import AppHeader from '../components/AppHeader';
import { Button } from '../ui';

interface Props {
  onBack: () => void;
  onStart: () => void;
  onLogoPress: () => void;
  onAccount: () => void;
}

/**
 * "Is SortedWill right for you?" — the full suitability guide, reached from the
 * landing page's "Read more" link.
 *
 * Until Dec 2026 this lived on the start screen behind a collapsed "What this
 * app can and cannot do" button. Luke asked for the start screen to be only the
 * "who is this will for?" choice, so the whole guide (who it suits, when to see
 * a solicitor, worth knowing either way) and the "see a solicitor" disclaimer
 * moved here, always open.
 */
export default function Suitability({ onBack, onStart, onLogoPress, onAccount }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <AppHeader onLogoPress={onLogoPress} onAccount={onAccount} />

      <ScrollView contentContainerStyle={[shared.scrollContent, { paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.column}>
          <TouchableOpacity onPress={onBack} accessibilityRole="link" style={styles.back}>
            <Text style={styles.backText}>← Back</Text>
          </TouchableOpacity>

          <Text style={shared.heading}>Is SortedWill right for you?</Text>
          <Text style={shared.sub}>
            Worth two minutes before you start. Some situations need a solicitor, and this says
            which.
          </Text>

          <SuitabilityLists />

          <Text style={styles.disclaimer}>
            SortedWill produces a document from the answers you give it. It does not read
            your circumstances and it is not legal advice. If anything on this page describes
            you, the cost of an hour with a solicitor is small next to the cost of getting
            this wrong.
          </Text>

          <Button label="Start a will" onPress={onStart} style={{ marginTop: 24 }} />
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
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },
  back: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.primary,
  },
  disclaimer: {
    fontSize: 12,
    color: C.textLight,
    lineHeight: 18,
    marginTop: 20,
  },
});
