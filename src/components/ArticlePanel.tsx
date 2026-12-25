import { useEffect, useState, type ReactNode } from 'react';
import { Image, Linking, View } from 'react-native';
import { articleUrl, type Article, type Summary } from '../lib/wikipedia';
import { loadSummary } from '../services/useArticles';
import { useSheet } from '../services/useSheet';
import { WindowTitle } from './Menu';
import { SheetScroll } from './Sheet';
import { Text } from './Text';
import { attempt, Button, colors, styles } from './ui';

/** The beginning of a Wikipedia article. `children` are more buttons. */
export function ArticlePanel({ article, onClose, children }: { article: Article; onClose: () => void; children: ReactNode }) {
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
  const { tall } = useSheet();
  const { summary, problem } = result?.for === article ? result : {};

  return (
    <>
      <WindowTitle title={article.title} onClose={onClose} />
      {!!summary?.about && <Text style={styles.small}>{summary.about}</Text>}
      <View style={[{ flexDirection: 'row', gap: 12 }, tall && { flex: 1 }]}>
        <SheetScroll style={[{ flex: 1 }, !tall && { maxHeight: 110 }]}>
          <Text style={styles.text}>{summary ? summary.text || 'This article has no introduction.' : (problem ?? 'Loading…')}</Text>
        </SheetScroll>
        {summary?.image && (
          <Image source={{ uri: summary.image }} style={{ width: 88, height: 88, borderRadius: 8, backgroundColor: colors.line }} />
        )}
      </View>
      <Text style={styles.small}>From Wikipedia (CC BY-SA 4.0)</Text>
      <View style={styles.buttons}>
        <Button
          title="Read article"
          kind="primary"
          onPress={() => attempt('Could not open the article', () => Linking.openURL(articleUrl(article)))}
        />
        {children}
      </View>
    </>
  );
}
