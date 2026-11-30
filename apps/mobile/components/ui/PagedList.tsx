import { useEffect, useRef, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { FlashList, type FlashListProps } from '@shopify/flash-list';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';

import { Button } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { PullToRefresh } from '@/components/ui/PullToRefresh';
import { QueryState } from '@/components/ui/QueryState';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/error-message';

interface PagedListProps<T> {
  query: UseInfiniteQueryResult<T[]>;
  label: string;
  keyOf: (item: T) => number;
  renderItem: (item: T, index: number) => ReactElement;
  empty: ReactElement;
  header?: ReactElement;
  /** 목록 끝에 붙인다. 다음 페이지 오류가 있으면 오류가 먼저다. */
  footer?: ReactElement | null;
  /** false면 끝에 닿아도 더 받지 않는다. */
  canLoadMore?: boolean;
  /** FlashList로 그대로 넘긴다. 중간에 바꾸지 않는다. */
  onViewableItemsChanged?: FlashListProps<T>['onViewableItemsChanged'];
  viewabilityConfig?: FlashListProps<T>['viewabilityConfig'];
  /**
   * FlashList는 기본으로 켜 둔다(보던 줄을 붙잡아, 위에 줄이 끼면 그만큼 스크롤한다).
   * 새 항목이 맨 위로 올라오는 목록은 `{ disabled: true }`로 꺼야 맨 위를 보던 사람에게 보인다.
   */
  maintainVisibleContentPosition?: FlashListProps<T>['maintainVisibleContentPosition'];
}

/** 끝에 닿으면 다음 페이지를 이어 받는 목록. */
export function PagedList<T>({
  query,
  label,
  keyOf,
  renderItem,
  empty,
  header,
  footer = null,
  canLoadMore = true,
  onViewableItemsChanged,
  viewabilityConfig,
  maintainVisibleContentPosition,
}: PagedListProps<T>) {
  const { space } = useTheme();
  const { fetchNextPage, isFetching } = query;
  const hasNextPage = canLoadMore && query.hasNextPage;
  // 다시 받는 중에 끝에 닿으면 목록은 다시 알려 주지 않으므로 기억했다가 이어 받는다.
  const reachedEnd = useRef(false);

  useEffect(() => {
    if (reachedEnd.current && !isFetching) {
      reachedEnd.current = false;
      if (hasNextPage) {
        void fetchNextPage();
      }
    }
  }, [fetchNextPage, hasNextPage, isFetching]);

  return (
    <View style={styles.fill}>
      <QueryState query={query}>
        {(items) => (
          <FlashList
            accessibilityLabel={label}
            data={items}
            keyExtractor={(item) => String(keyOf(item))}
            renderItem={({ item, index }) => renderItem(item, index)}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            maintainVisibleContentPosition={maintainVisibleContentPosition}
            onEndReached={() => {
              if (query.isFetchingNextPage) {
                return;
              }
              if (isFetching) {
                reachedEnd.current = true;
              } else if (hasNextPage) {
                void fetchNextPage();
              }
            }}
            ListHeaderComponent={header}
            ListFooterComponent={
              query.isFetchNextPageError ? (
                <View style={{ gap: space(2) }}>
                  <ErrorBanner message={errorMessage(query.error)} />
                  <Button
                    label="다시 시도"
                    variant="secondary"
                    onPress={() => void fetchNextPage()}
                  />
                </View>
              ) : (
                footer
              )
            }
            ListEmptyComponent={empty}
            automaticallyAdjustKeyboardInsets
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={<PullToRefresh onRefresh={query.refetch} />}
          />
        )}
      </QueryState>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
