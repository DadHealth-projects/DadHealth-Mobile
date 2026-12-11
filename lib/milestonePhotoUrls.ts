export const MILESTONE_PHOTO_URL_TTL = 900;

type MilestonePhotoReference = {
  id: string;
  photo_url: string | null;
};

type SignedPhoto = {
  path: string | null;
  signedUrl: string | null;
  error: string | null;
};

type SignPhotos = (
  paths: string[],
  expiresIn: number
) => Promise<{
  data: SignedPhoto[] | null;
  error: unknown;
}>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveMilestonePhotoUrls(
  userId: string,
  milestones: MilestonePhotoReference[],
  signPhotos: SignPhotos
): Promise<Record<string, string>> {
  if (!UUID_PATTERN.test(userId)) {
    throw new Error('Invalid milestone photo owner');
  }

  const requested = new Map<string, string>();

  for (const milestone of milestones) {
    if (!milestone.photo_url) continue;
    if (!UUID_PATTERN.test(milestone.id)) continue;

    requested.set(
      userId + '/' + milestone.id + '.jpg',
      milestone.id
    );
  }

  if (requested.size === 0) return {};

  const { data, error } = await signPhotos(
    Array.from(requested.keys()),
    MILESTONE_PHOTO_URL_TTL
  );

  if (error || !data) {
    throw new Error('Unable to authorize milestone photos');
  }

  const urls: Record<string, string> = {};

  for (const item of data) {
    if (item.error || !item.path || !item.signedUrl) continue;

    const milestoneId = requested.get(item.path);
    if (!milestoneId) continue;

    urls[milestoneId] = item.signedUrl;
  }

  return urls;
}
