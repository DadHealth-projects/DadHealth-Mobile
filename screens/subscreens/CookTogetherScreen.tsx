import React, { useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation, useRoute, type RouteProp, type NavigationProp } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";

import AppTopBar from "../../components/AppTopBar";
import ScreenErrorNotice from "../../components/ScreenErrorNotice";
import LimeButton from "../../components/LimeButton";
import ScreenHero from "../../components/mockup/ScreenHero";
import { useAuth } from "../../contexts/AuthContext";
import { useNetworkStatus } from "../../contexts/NetworkContext";
import { useDashboard } from "../../hooks/useDashboard";
import {
  type CookTogetherRecipe,
  loadRecipeDetails,
  useCookTogetherRecipes,
} from "../../hooks/useCookTogetherRecipes";
import type { AppStackParamList } from "../../navigation/AppNavigator";
import { colors } from "../../theme";

const DIFFICULTIES = [
  { value: "all", label: "All difficulty" },
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
] as const;
const TIMES = [
  { value: "all", label: "Any time" },
  { value: 15, label: "Under 15 min" },
  { value: 30, label: "Under 30 min" },
  { value: 45, label: "Under 45 min" },
] as const;

export default function CookTogetherScreen() {
  const navigation = useNavigation<NavigationProp<AppStackParamList>>();
  const { user } = useAuth();
  const { isOffline, showOfflineAction } = useNetworkStatus();
  const { refresh: refreshDashboard } = useDashboard(user?.id);
  const route = useRoute<RouteProp<AppStackParamList, "CookTogether">>();
  const weeklyOnly = route.params?.weeklyOnly === true;
  const recipeId = route.params?.recipeId;
  const recipeData = useCookTogetherRecipes(user?.id, weeklyOnly);
  const [active, setActive] = useState<CookTogetherRecipe | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openingLock = useRef(false);
  const detailVersion = useRef(0);
  const detailOwner = useRef(user?.id);
  detailOwner.current = user?.id;

  useEffect(() => {
    setActive(null);
    setOpeningId(null);
    openingLock.current = false;
    return () => { detailVersion.current += 1; };
  }, [user?.id]);
  const [openFilter, setOpenFilter] = useState<"difficulty" | "time" | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{
    title: string;
    activeMinutes: number;
  } | null>(null);

  useEffect(() => {
    if (!completion || weeklyOnly) return;
    const timer = setTimeout(() => setCompletion(null), 30_000);
    return () => clearTimeout(timer);
  }, [completion, weeklyOnly]);

  const chooseDifficulty = (value: "all" | "easy" | "medium") => {
    recipeData.setFilters((current) => ({ ...current, difficulty: value }));
    setOpenFilter(null);
  };
  const chooseTime = (value: "all" | number) => {
    recipeData.setFilters((current) => ({ ...current, maxMins: value }));
    setOpenFilter(null);
  };
  const openRecipe = async (recipeId: string) => {
    if (isOffline) { showOfflineAction("cook_together"); return; }
    if (openingLock.current) return;
    const version = ++detailVersion.current;
    const owner = user?.id;
    const valid = () => version === detailVersion.current && detailOwner.current === owner;
    openingLock.current = true;
    setOpeningId(recipeId);
    setMessage(null);
    setCompletion(null);
    try {
      const recipe = await loadRecipeDetails(recipeId);
      if (valid()) setActive(recipe);
    } catch {
      if (valid()) setMessage("We could not load this recipe. Please try again.");
    } finally {
      if (valid()) {
        openingLock.current = false;
        setOpeningId(null);
      }
    }
  };

  useEffect(() => {
    if (!weeklyOnly || !recipeId || !user?.id) return;
    if (isOffline) {
      setMessage("You're offline. Connect to the internet to open this recipe.");
      return;
    }
    void openRecipe(recipeId);
  }, [weeklyOnly, recipeId, user?.id, isOffline]);

  const closeRecipe = () => {
    if (weeklyOnly) {
      navigation.goBack();
      return;
    }
    setActive(null);
  };

  const difficultyLabel = DIFFICULTIES.find(
    (item) => item.value === recipeData.filters.difficulty,
  )?.label;
  const timeLabel = TIMES.find(
    (item) => item.value === recipeData.filters.maxMins,
  )?.label;

  const recipeDetail = (
    <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-dark">
          <ScrollView contentContainerClassName="px-lg py-lg gap-xl">
            <View className="flex-row items-center justify-between">
              <Text className="font-heading-bold text-lime text-[11px] uppercase">
                Step by step
              </Text>
              <Pressable
                onPress={closeRecipe}
                className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"
              >
                <Feather name="x" size={20} color={colors.text} />
              </Pressable>
            </View>
            <View>
              <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 28, lineHeight: 35 }}>
                {active?.title}
              </Text>
              <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 8 }}>
                {active?.prep_mins} minutes · {active?.ingredients.length} ingredients · Kid friendly
              </Text>
            </View>
            <View>
              <Text className="font-heading-bold text-lime text-[11px] uppercase mb-md">
                Ingredients
              </Text>
              {active?.ingredients.length ? (
                active.ingredients.map((ingredient) => (
                  <Text
                    key={ingredient}
                    className="rounded-[12px] bg-surface font-body text-white" style={{ paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8, fontSize: 14, lineHeight: 22 }}
                  >
                    {ingredient}
                  </Text>
                ))
              ) : (
                <Text className="font-body text-muted-text">
                  Ingredients coming soon.
                </Text>
              )}
            </View>
            <View style={{ gap: 16 }}>
              {active?.steps.length ? (
                active.steps.map((step, index) => (
                  <View
                    key={`${step.instruction}-${index}`}
                    className="rounded-[20px] bg-surface" style={{ padding: 18, gap: 8 }}
                  >
                    <Text className="font-heading-bold text-lime text-[11px] uppercase">
                      Step {index + 1}
                    </Text>
                    {step.title ? (
                      <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 16, lineHeight: 22 }}>
                        {step.title}
                      </Text>
                    ) : null}
                    <Text className="font-body text-white" style={{ fontSize: 14, lineHeight: 23 }}>
                      {step.instruction}
                    </Text>
                    {step.kid_instruction ? (
                      <View className="rounded-[14px] bg-lime/10 border border-lime/20" style={{ padding: 14, marginTop: 6 }}>
                        <Text className="font-body text-white text-[14px]">
                          <Text className="font-heading-bold text-lime uppercase">
                            Kid job:{" "}
                          </Text>
                          {step.kid_instruction}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ))
              ) : (
                <Text className="font-body text-muted-text">
                  Steps coming soon.
                </Text>
              )}
            </View>
            <ScreenErrorNotice message={message} />
            {active ? (
              <LimeButton
                label={
                  recipeData.completedIds.has(active.id)
                    ? "Cook again"
                    : "Complete & log Bond time"
                }
                loading={recipeData.busyId === active.id}
                loadingLabel="Saving…"
                onPress={() => {
                  const recipe = active;
                  if (!recipe) return;
                  if (isOffline) { showOfflineAction("cook_together"); return; }
                  void recipeData.complete(recipe).then((result) => {
                    setMessage(result.error);
                    if (!result.error) {
                      setCompletion({ title: recipe.title, activeMinutes: recipe.prep_mins });
                      setActive(null);
                      void refreshDashboard();
                    }
                  });
                }}
              />
            ) : null}
          </ScrollView>
        </SafeAreaView>
  );

  if (weeklyOnly) {
    if (active) return recipeDetail;

    return (
      <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-dark">
        <ScrollView contentContainerClassName="px-lg py-lg gap-xl">
          <View className="flex-row items-center justify-between">
            <Text className="font-heading-bold text-lime text-[11px] uppercase">
              This week's recipe
            </Text>
            <Pressable
              onPress={closeRecipe}
              accessibilityRole="button"
              accessibilityLabel="Close recipe"
              className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"
            >
              <Feather name="x" size={20} color={colors.text} />
            </Pressable>
          </View>
          {completion ? (
          <View
            accessibilityLiveRegion="polite"
            className="flex-row items-start rounded-[24px] border border-lime/25 bg-surface" style={{ padding: 18, gap: 14 }}
          >
            <Feather name="check-circle" size={20} color={colors.lime} />
            <View className="flex-1" style={{ minWidth: 0, gap: 6 }}>
              <Text className="font-heading-bold text-lime text-[13px] uppercase">
                Recipe complete
              </Text>
              <Text className="font-body text-white" style={{ fontSize: 14, lineHeight: 22, marginTop: 4 }}>
                {completion.title} was logged as {completion.activeMinutes} minutes of Bond time.
              </Text>
              {recipeData.bondScore != null ? (
                <Text className="font-heading-bold text-white text-[12px] uppercase mt-sm">
                  Your Bond score is now {recipeData.bondScore}.
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
          <View style={{ gap: 16 }}>
            {!completion && !active ? (
              openingId || (recipeId && !message) ? (
                <View style={{ gap: 24 }}>
                  <View className="h-[32px] w-3/4 rounded-lg bg-white/5" />
                  <View className="h-[16px] w-1/2 rounded-lg bg-white/5" />
                  <View style={{ gap: 8 }}>
                    <View className="h-[14px] w-1/4 rounded-lg bg-white/5" />
                    {[0, 1, 2].map((item) => (
                      <View
                        key={item}
                        className="h-[48px] rounded-[12px] bg-white/5"
                      />
                    ))}
                  </View>
                  {[0, 1].map((item) => (
                    <View
                      key={item}
                      className="h-[120px] rounded-[20px] bg-white/5"
                    />
                  ))}
                </View>
              ) : (
                <Text className="font-body text-white">
                  {message ?? route.params?.unavailableMessage ??
                    "No recipe is scheduled for this week."}
                </Text>
              )
            ) : null}
            {recipeId && message && !openingId && !active && !isOffline ? (
              <LimeButton
                label="Try again"
                onPress={() => void openRecipe(recipeId)}
              />
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-dark">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerClassName="px-lg pt-lg pb-xl gap-xl"
      >
        <AppTopBar
          leftAccessory={
            <Pressable
              onPress={() => navigation.goBack()}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              className="h-[44px] w-[44px] rounded-full border border-track bg-surface-raised items-center justify-center"
            >
              <Feather name="chevron-left" size={20} color={colors.text} />
            </Pressable>
          }
        />
        <ScreenHero
          eyebrow="Cook together"
          headline={"Connection in\nthe kitchen"}
          sub="Cook with your child and log it as Bond time."
        />
        <View className="flex-row items-center justify-between rounded-[24px] bg-surface" style={{ padding: 18, gap: 12 }}>
          <Text className="font-heading-bold text-lime text-[11px] uppercase">
            Bond score
          </Text>
          <Text className="font-heading-bold text-lime text-[22px]">
            {recipeData.bondScore ?? "0"}
          </Text>
        </View>
        {completion ? (
          <View
            accessibilityLiveRegion="polite"
            className="flex-row items-start rounded-[24px] border border-lime/25 bg-surface" style={{ padding: 18, gap: 14 }}
          >
            <Feather name="check-circle" size={20} color={colors.lime} />
            <View className="flex-1" style={{ minWidth: 0, gap: 6 }}>
              <Text className="font-heading-bold text-lime text-[13px] uppercase">
                Recipe complete
              </Text>
              <Text className="font-body text-white" style={{ fontSize: 14, lineHeight: 22, marginTop: 4 }}>
                {completion.title} was logged as {completion.activeMinutes} minutes of Bond time.
              </Text>
              {recipeData.bondScore != null ? (
                <Text className="font-heading-bold text-white text-[12px] uppercase mt-sm">
                  Your Bond score is now {recipeData.bondScore}.
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View className="flex-row" style={{ gap: 12 }}>
          <Filter
            label="Difficulty"
            value={difficultyLabel ?? "All difficulty"}
            open={openFilter === "difficulty"}
            onPress={() =>
              setOpenFilter((value) =>
                value === "difficulty" ? null : "difficulty",
              )
            }
          />
          <Filter
            label="Time"
            value={timeLabel ?? "Any time"}
            open={openFilter === "time"}
            onPress={() =>
              setOpenFilter((value) => (value === "time" ? null : "time"))
            }
          />
        </View>
        {openFilter === "difficulty" ? (
          <Options
            items={DIFFICULTIES}
            selected={recipeData.filters.difficulty}
            onSelect={chooseDifficulty}
          />
        ) : null}
        {openFilter === "time" ? (
          <Options
            items={TIMES}
            selected={recipeData.filters.maxMins}
            onSelect={chooseTime}
          />
        ) : null}
        <ScreenErrorNotice message={message} />
        {recipeData.loading ? (
          <View className="gap-sm">
            {[0, 1, 2].map((item) => (
              <View
                key={item}
                className="h-[220px] rounded-button bg-white/5"
              />
            ))}
          </View>
        ) : recipeData.recipes.length === 0 && (recipeData.error || isOffline) ? null : recipeData.recipes.length === 0 ? (
          <Text className="font-body text-muted-text text-[14px]">
            No recipes match those filters yet.
          </Text>
        ) : (
          <View style={{ gap: 16 }}>
            {recipeData.recipes.map((recipe) => {
              const saved = recipeData.savedIds.has(recipe.id);
              const completed = recipeData.completedIds.has(recipe.id);
              return (
                <View
                  key={recipe.id}
                  className="overflow-hidden rounded-[24px] border border-track bg-surface"
                >
                  {recipe.image_url ? (
                    <Image
                      source={{ uri: recipe.image_url }}
                      className="h-[180px] w-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="h-[110px] items-center justify-center bg-lime/5">
                      <Feather name="coffee" size={26} color={colors.lime} />
                    </View>
                  )}
                  <View style={{ padding: 18, gap: 16 }}>
                    <View className="flex-row items-start" style={{ gap: 12 }}>
                      <View className="flex-1" style={{ minWidth: 0, gap: 6 }}>
                        <Text className="font-heading-bold text-lime text-[10px] tracking-label uppercase mb-xs">
                          Cook Together
                        </Text>
                        <Text className="font-heading-bold text-white uppercase" style={{ fontSize: 19, lineHeight: 25 }}>
                          {recipe.title}
                        </Text>
                        <Text className="font-body text-muted-text" style={{ fontSize: 14, lineHeight: 22, marginTop: 4 }}>
                          {recipe.description ??
                            "A simple recipe to cook with your kids."}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          if (isOffline) { showOfflineAction("cook_together"); return; }
                          void recipeData.toggleSaved(recipe.id).then((result) => setMessage(result.error));
                        }}
                        accessibilityLabel={
                          saved ? "Unsave recipe" : "Save recipe"
                        }
                      >
                        <Feather
                          name="bookmark"
                          size={21}
                          color={saved ? colors.lime : colors.tertiaryText}
                        />
                      </Pressable>
                    </View>
                    <View className="flex-row flex-wrap" style={{ gap: 12 }}>
                      <Text className="font-heading-bold text-muted-text text-[11px] uppercase">
                        {recipe.prep_mins} min
                      </Text>
                      <Text className="font-heading-bold text-lime text-[11px] uppercase">
                        Kid friendly
                      </Text>
                      {completed ? (
                        <Text className="font-heading-bold text-lime text-[11px] uppercase">
                          Done
                        </Text>
                      ) : null}
                    </View>
                    <LimeButton
                      label={completed ? "Cook again" : "Start recipe"}
                      loading={openingId === recipe.id}
                      loadingLabel="Opening recipe…"
                      disabled={openingId !== null}
                      onPress={() => void openRecipe(recipe.id)}
                    />
                  </View>
                </View>
              );
            })}
            {recipeData.hasMore && !isOffline ? (
              <LimeButton
                label="Load more recipes"
                loading={recipeData.loadingMore}
                loadingLabel="Loading recipes…"
                onPress={() => void recipeData.loadMore()}
              />
            ) : null}
          </View>
        )}
      </ScrollView>
      <Modal
        visible={Boolean(active)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeRecipe}
      >
        {recipeDetail}
      </Modal>
    </SafeAreaView>
  );
}

function Filter({
  label,
  value,
  open,
  onPress,
}: {
  label: string;
  value: string;
  open: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-1 min-w-0 rounded-[16px] bg-surface" style={{ paddingHorizontal: 14, paddingVertical: 14, minHeight: 68, gap: 6 }}
    >
      <Text className="font-heading-bold text-lime uppercase" style={{ fontSize: 11, lineHeight: 16 }}>
        {label}
      </Text>
      <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
        <Text className="flex-1 font-body text-white" style={{ fontSize: 14, lineHeight: 20 }}>{value}</Text>
        <Feather
          name={open ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.lime}
        />
      </View>
    </Pressable>
  );
}
function Options<T extends string | number>({
  items,
  selected,
  onSelect,
}: {
  items: readonly { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <View className="rounded-[16px] bg-surface-raised overflow-hidden" style={{ padding: 8 }}>
      {items.map((item) => (
        <Pressable
          key={String(item.value)}
          onPress={() => onSelect(item.value)}
          className="flex-row items-center justify-between border-b border-white/5" style={{ minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, gap: 12 }}
        >
          <Text className="font-body text-white text-[14px]">{item.label}</Text>
          {item.value === selected ? (
            <Feather name="check" size={16} color={colors.lime} />
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}
