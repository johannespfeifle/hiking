import { useEffect, useState, type ReactNode } from 'react';
import { Image, Linking, ScrollView, View } from 'react-native';
import { articleUrl, type Article, type Summary } from '../lib/wikipedia';
import { loadSummary } from '../services/useArticles';
import { Text } from './Text';
import { attempt, Button, colors, styles } from './ui';

/** The beginning of a Wikipedia article. `children` are more buttons. */
export function ArticlePanel({ article, children }: { article: Article; children: ReactNode }) {
  const [result, setResult] = useState<{ for: Article; summary?: Summary; problem?: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadSummary(article).then(
      (summary) => !cancelled && setResult({ for: article, summary }),
      (e) => !cancelled && setResult({ for: article, problem: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [article]);
  const { summary, problem } = result?.for === article ? result : {};

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.heading}>{article.title}</Text>
          {!!summary?.about && <Text style={styles.small}>{summary.about}</Text>}
        </View>
        {summary?.image && (
          <Image source={{ uri: summary.image }} style={{ width: 88, height: 88, borderRadius: 8, backgroundColor: colors.line }} />
        )}
      </View>
      <ScrollView style={{ maxHeight: 110 }}>
        <Text style={styles.text}>{summary ? summary.text || 'This article has no introduction.' : (problem ?? 'Loading…')}</Text>
      </ScrollView>
      <Text style={styles.small}>From Wikipedia (CC BY-SA 4.0)</Text>
      <View style={styles.buttons}>
        <Button
          title="Read article"
          kind="primary"
          onPress={() => attempt('Could not open the article', () => Linking.openURL(articleUrl(article)))}
        />
        {children}
      </View>
    </View>
  );
}
