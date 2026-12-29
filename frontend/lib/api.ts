import { IVideo, ISettings, HomeSections, VideoListResponse, IDriveVideo, DriveVideoListResponse, IEmbedVideo, EmbedVideoListResponse } from '../types';

const API_BASE_URL = typeof window !== 'undefined'
  ? (process.env.NEXT_PUBLIC_BACKEND_URL ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/api` : '/api')
  : (process.env.NEXT_PUBLIC_BACKEND_URL ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/api` : 'http://127.0.0.1:3000/api');

class ApiClient {
  private streamUrlCache: Map<string, { url: string; expiry: number }> = new Map();

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${API_BASE_URL}${endpoint}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (typeof window !== 'undefined') {
      const storedToken = localStorage.getItem('metime_auth_token');
      if (storedToken) {
        headers['Authorization'] = `Bearer ${storedToken}`;
      }
    }

    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include', // Include HttpOnly cookies
    });

    const data = await response.json();

    if (!response.ok) {
      if (response.status === 401 && endpoint !== '/auth/login') {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('metime_auth_token');
          window.dispatchEvent(new CustomEvent('app:unauthorized'));
        }
      }
      const errorMessage = data.error?.message || 'An error occurred during API request';
      throw new Error(errorMessage);
    }

    // Never send a file to a legacy relay, even during a staggered deployment.
    if (data?.uploadUrl && typeof window !== 'undefined') {
      const target = new URL(data.uploadUrl, API_BASE_URL.startsWith('/') ? window.location.origin : API_BASE_URL);
      const apiOrigin = new URL(API_BASE_URL, window.location.origin).origin;
      if (target.protocol !== 'https:' || [window.location.origin, apiOrigin].includes(target.origin)) {
        throw new Error('Direct storage upload is unavailable. Check B2 configuration.');
      }
    }
    return data;
  }

  // Auth Endpoints
  async login(password: string) {
    const res = await this.request<{ success: boolean; token?: string; user: any; settings: ISettings }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });

    if (res.token && typeof window !== 'undefined') {
      localStorage.setItem('metime_auth_token', res.token);
    }
    return res;
  }

  async logout() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('metime_auth_token');
    }
    return this.request<{ success: boolean }>('/auth/logout', {
      method: 'POST',
    });
  }

  async getMe() {
    return this.request<{
      success: boolean;
      authenticated: boolean;
      user?: any;
      settings?: ISettings;
    }>('/auth/me', {
      method: 'GET',
    });
  }

  // Video & Library Endpoints
  async getLibraryHome() {
    return this.request<{ success: boolean } & HomeSections>('/library/home', {
      method: 'GET',
    });
  }

  async listVideos(params: {
    page?: number;
    limit?: number;
    search?: string;
    tag?: string;
    sort?: string;
    filter?: string;
  }) {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    if (params.search) query.append('search', params.search);
    if (params.tag) query.append('tag', params.tag);
    if (params.sort) query.append('sort', params.sort);
    if (params.filter) query.append('filter', params.filter);

    return this.request<VideoListResponse>(`/videos?${query.toString()}`, {
      method: 'GET',
    });
  }

  async initiateUpload(payload: {
    title: string;
    filename: string;
    mimeType: string;
    size: number;
    tags?: string[];
    notes?: string;
  }) {
    return this.request<{
      success: boolean;
      uploadUrl: string;
      storageKey: string;
      videoId: string;
    }>('/videos/upload/initiate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /**
   * Initiate upload for direct B2 thumbnail uploads
   */
  async initiateThumbnailUpload(payload: {
    filename?: string;
    mimeType?: string;
    size?: number;
    videoId?: string;
  }) {
    try {
      return await this.request<{
        success: boolean;
        uploadUrl: string;
        storageKey: string;
      }>('/thumbnails/upload/initiate', {
        method: 'POST',
        body: JSON.stringify({
          filename: payload.filename || 'thumbnail.webp',
          mimeType: payload.mimeType || 'image/webp',
          size: payload.size || 1024,
          videoId: payload.videoId,
        }),
      });
    } catch {
      return await this.request<{
        success: boolean;
        uploadUrl: string;
        storageKey: string;
      }>('/videos/upload/initiate', {
        method: 'POST',
        body: JSON.stringify({
          title: 'Thumbnail',
          filename: payload.filename || 'thumbnail.webp',
          mimeType: payload.mimeType || 'image/webp',
          size: payload.size || 1024,
        }),
      });
    }
  }

  /**
   * Initiate upload for direct B2 thumbnail uploads (backward compatible alias)
   */
  async initiateUploadDirect(payload: {
    filename: string;
    mimeType: string;
    size: number;
  }) {
    return this.initiateThumbnailUpload(payload);
  }

  async completeUpload(payload: {
    title: string;
    originalFilename: string;
    storageKey: string;
    thumbnailKey?: string;
    blurhash?: string;
    mimeType: string;
    size: number;
    duration?: number;
    tags?: string[];
    notes?: string;
  }) {
    return this.request<{ success: boolean; video: IVideo }>('/videos/upload/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async attachThumbnail(id: string, thumbnailKey: string, blurhash?: string, thumbnailStorageAccount: string = 'account2') {
    return this.request<{ success: boolean; video: IVideo; thumbnailUrl?: string }>(`/videos/${id}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({ thumbnailKey, blurhash, thumbnailStorageAccount }),
    });
  }

  /**
   * Check upload status for chunk resuming
   */
  async getUploadStatus(key: string): Promise<{
    success: boolean;
    exists: boolean;
    uploadedBytes: number;
    totalSize: number;
    completed: boolean;
  }> {
    try {
      return await this.request<{
        success: boolean;
        exists: boolean;
        uploadedBytes: number;
        totalSize: number;
        completed: boolean;
      }>(`/upload-status?key=${encodeURIComponent(key)}`, {
        method: 'GET',
      });
    } catch {
      return {
        success: false,
        exists: false,
        uploadedBytes: 0,
        totalSize: 0,
        completed: false,
      };
    }
  }

  /**
   * Helper to fetch all videos across all pagination pages (e.g. for batch migrations)
   */
  async getAllVideos(): Promise<IVideo[]> {
    const allVideos: IVideo[] = [];
    let page = 1;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const res = await this.listVideos({ page, limit });
      if (res.videos && res.videos.length > 0) {
        allVideos.push(...res.videos);
        if (allVideos.length >= res.total || res.videos.length < limit) {
          hasMore = false;
        } else {
          page += 1;
        }
      } else {
        hasMore = false;
      }
    }

    return allVideos;
  }

  async getVideoDetails(id: string) {
    return this.request<{ success: boolean; video: IVideo }>(`/videos/${id}`, {
      method: 'GET',
    });
  }

  async updateVideoMetadata(
    id: string,
    payload: { title?: string; tags?: string[]; notes?: string; favorite?: boolean }
  ) {
    return this.request<{ success: boolean; video: IVideo }>(`/videos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteVideo(id: string) {
    return this.request<{ success: boolean; message: string }>(`/videos/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * Get stream URL with caching and rotation support
   * Tokens are short-lived (5 min) and need frequent refresh
   */
  async getStreamUrl(id: string, forceRefresh: boolean = false) {
    // Check cache
    if (!forceRefresh && this.streamUrlCache.has(id)) {
      const cached = this.streamUrlCache.get(id)!;
      if (cached.expiry > Date.now()) {
        return { success: true, streamUrl: cached.url };
      }
      this.streamUrlCache.delete(id);
    }

    const res = await this.request<{ success: boolean; streamUrl: string }>(
      `/videos/${id}/stream-url`,
      { method: 'GET' }
    );

    if (res.success && res.streamUrl) {
      // Cache for 4 minutes (token expires in 5 minutes)
      this.streamUrlCache.set(id, {
        url: res.streamUrl,
        expiry: Date.now() + 4 * 60 * 1000,
      });
    }

    return res;
  }

  /**
   * Refresh stream URL for token rotation
   * Should be called every 30 seconds during playback
   */
  async refreshStreamUrl(id: string) {
    return this.getStreamUrl(id, true);
  }

  async getDownloadUrl(id: string) {
    return this.request<{ success: boolean; downloadUrl: string }>(`/videos/${id}/download-url`, {
      method: 'GET',
    });
  }

  async updateProgress(id: string, position: number, duration?: number) {
    return this.request<{ success: boolean; lastPosition: number }>(`/videos/${id}/progress`, {
      method: 'PATCH',
      body: JSON.stringify({ position, duration }),
    });
  }

  async recordPlay(id: string) {
    return this.request<{ success: boolean; playCount: number }>(`/videos/${id}/play`, {
      method: 'POST',
    });
  }

  async toggleFavorite(id: string) {
    return this.request<{ success: boolean; favorite: boolean }>(`/videos/${id}/favorite`, {
      method: 'POST',
    });
  }

  // Settings Endpoints
  async getSettings() {
    return this.request<{ success: boolean; settings: ISettings }>('/settings', {
      method: 'GET',
    });
  }

  async updateSettings(payload: Partial<ISettings>) {
    return this.request<{ success: boolean; settings: ISettings }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async clearWatchHistory() {
    return this.request<{ success: boolean; message: string }>('/settings/clear-history', {
      method: 'POST',
    });
  }

  /**
   * Batch generate thumbnails for existing videos
   */
  async batchGenerateThumbnails(videoIds: string[]) {
    return this.request<{
      success: boolean;
      message: string;
      results: any;
    }>('/thumbnails/batch-generate', {
      method: 'POST',
      body: JSON.stringify({ videoIds }),
    });
  }

  /**
   * Get thumbnail URL (cached separately from stream URLs)
   */
  async getThumbnailUrl(id: string) {
    return this.request<{ success: boolean; thumbnailUrl: string }>(
      `/videos/${id}/thumbnail-url`,
      { method: 'GET' }
    );
  }

  /**
   * Get 5-6 random video suggestions excluding the current playing video
   * Samples directly from the user's MongoDB database (400+ videos) with B2 thumbnails
   */
  async getSuggestions(currentVideoId?: string): Promise<{ success: boolean; videos: IVideo[] }> {
    const query = currentVideoId ? `?currentVideoId=${encodeURIComponent(currentVideoId)}&t=${Date.now()}` : `?t=${Date.now()}`;

    // 1. Try dedicated /suggestion route without custom Cache-Control header (prevents CORS preflight error)
    try {
      const res = await this.request<{ success: boolean; videos: IVideo[] }>(`/suggestion${query}`, {
        method: 'GET',
      });
      if (res && res.success && Array.isArray(res.videos) && res.videos.length > 0) {
        return res;
      }
    } catch {
      // If /suggestion returned 404 or failed, proceed to direct DB sampling
    }

    // 2. Query real videos directly from the user's database via listVideos
    // Uses standard page/limit pagination across total videos (100% stable on all backend versions)
    try {
      const initial = await this.listVideos({ page: 1, limit: 1 }).catch(() => null);
      const total = initial?.total || 0;

      let candidatePool: IVideo[] = [];

      if (total > 0) {
        const pageSize = 6;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const randomPage = Math.floor(Math.random() * totalPages) + 1;

        const pageRes = await this.listVideos({
          page: randomPage,
          limit: pageSize,
        }).catch(() => null);

        if (pageRes?.videos && pageRes.videos.length > 0) {
          candidatePool = pageRes.videos.filter((v) => !currentVideoId || v._id !== currentVideoId);
        }

        // If we need more videos to reach 6, sample another random page across the 400+ videos
        if (candidatePool.length < 6 && totalPages > 1) {
          const secondPage = ((randomPage + Math.floor(Math.random() * (totalPages - 1)) + 1) % totalPages) || 1;
          const secondRes = await this.listVideos({
            page: secondPage,
            limit: pageSize,
          }).catch(() => null);

          if (secondRes?.videos) {
            const more = secondRes.videos.filter(
              (v) => (!currentVideoId || v._id !== currentVideoId) && !candidatePool.some((p) => p._id === v._id)
            );
            candidatePool = [...candidatePool, ...more];
          }
        }
      }

      if (candidatePool.length > 0) {
        // Deduplicate
        const uniqueMap = new Map<string, IVideo>();
        candidatePool.forEach((v) => {
          if (v && v._id && (!currentVideoId || v._id !== currentVideoId)) {
            uniqueMap.set(v._id, v);
          }
        });
        const uniqueList = Array.from(uniqueMap.values());

        // Truly randomize with Fisher-Yates shuffle
        for (let i = uniqueList.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [uniqueList[i], uniqueList[j]] = [uniqueList[j], uniqueList[i]];
        }

        return { success: true, videos: uniqueList.slice(0, 6) };
      }
    } catch (err) {
      console.warn('Real database sampling via listVideos error:', err);
    }

    return { success: true, videos: [] };
  }

  /**
   * Update master admin password from settings
   */
  async updateAdminPassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>('/settings/admin/update-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  // ── Google Drive Public Video Gallery & B2 Custom Thumbnails ──

  async listDriveVideos(params: {
    page?: number;
    limit?: number;
    search?: string;
    sort?: string;
  } = {}): Promise<DriveVideoListResponse> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    if (params.search) query.append('search', params.search);
    if (params.sort) query.append('sort', params.sort);

    const queryString = query.toString();
    const endpoint = `/drive/videos${queryString ? `?${queryString}` : ''}`;
    return this.request<DriveVideoListResponse>(endpoint, { method: 'GET' });
  }

  async syncDriveFolder(folderUrl?: string): Promise<{
    success: boolean;
    message: string;
    folderId: string;
    syncedCount: number;
    newCount: number;
    videos: IDriveVideo[];
  }> {
    return this.request('/drive/sync', {
      method: 'POST',
      body: JSON.stringify({ folderUrl }),
    });
  }

  async getDriveVideoDetails(id: string): Promise<{ success: boolean; video: IDriveVideo }> {
    return this.request(`/drive/videos/${id}`, { method: 'GET' });
  }

  async updateDriveVideoMetadata(
    id: string,
    payload: { title?: string; tags?: string[]; notes?: string; favorite?: boolean }
  ): Promise<{ success: boolean; video: IDriveVideo }> {
    return this.request(`/drive/videos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async initiateDriveThumbnailUpload(payload: {
    filename?: string;
    mimeType?: string;
    driveFileId?: string;
  }): Promise<{
    success: boolean;
    uploadUrl: string;
    storageKey: string;
    storageAccount: string;
    driveFileId: string;
  }> {
    return this.request('/drive/thumbnails/upload/initiate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async attachDriveThumbnail(id: string, payload: {
    thumbnailKey: string;
    blurhash?: string;
    storageAccount?: string;
  }): Promise<{ success: boolean; video: IDriveVideo; thumbnailUrl: string }> {
    return this.request(`/drive/videos/${id}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async completeDriveThumbnailUpload(payload: {
    driveFileId?: string;
    id?: string;
    storageKey: string;
    blurhash?: string;
    storageAccount?: string;
  }): Promise<{ success: boolean; video: IDriveVideo; thumbnailUrl: string }> {
    const targetId = payload.id || payload.driveFileId;
    return this.request(`/drive/videos/${targetId}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({
        thumbnailKey: payload.storageKey,
        blurhash: payload.blurhash,
        storageAccount: payload.storageAccount,
      }),
    });
  }

  async getDriveStreamUrl(id: string): Promise<{
    success: boolean;
    driveFileId: string;
    streamUrl: string;
    embedPreviewUrl: string;
    thumbnailUrl?: string;
    title: string;
  }> {
    return this.request(`/drive/videos/${id}/stream`, { method: 'GET' });
  }

  // ── Embedded External Videos (Separate Module) ──

  async listEmbeds(params: {
    page?: number;
    limit?: number;
    search?: string;
    sort?: string;
    filter?: string;
  } = {}): Promise<EmbedVideoListResponse> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    if (params.search) query.append('search', params.search);
    if (params.sort) query.append('sort', params.sort);
    if (params.filter) query.append('filter', params.filter);
    const qs = query.toString();
    return this.request<EmbedVideoListResponse>(`/embeds${qs ? `?${qs}` : ''}`, { method: 'GET' });
  }

  async createEmbed(payload: {
    url: string;
    title?: string;
    tags?: string[] | string;
    notes?: string;
    embedUrl?: string;
  }): Promise<{ success: boolean; embed: IEmbedVideo; updatedExisting?: boolean }> {
    return this.request('/embeds', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getEmbedDetails(id: string): Promise<{ success: boolean; embed: IEmbedVideo }> {
    return this.request(`/embeds/${id}`, { method: 'GET' });
  }

  async updateEmbedMetadata(
    id: string,
    payload: {
      title?: string;
      tags?: string[];
      notes?: string;
      favorite?: boolean;
      embedUrl?: string;
      directMediaUrl?: string;
      thumbnailUrl?: string;
    }
  ): Promise<{ success: boolean; embed: IEmbedVideo }> {
    return this.request(`/embeds/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteEmbed(id: string): Promise<{ success: boolean; message: string }> {
    return this.request(`/embeds/${id}`, { method: 'DELETE' });
  }

  async recordEmbedPlay(id: string): Promise<{ success: boolean; playCount: number }> {
    return this.request(`/embeds/${id}/play`, { method: 'POST' });
  }

  async refreshEmbedMetadata(id: string): Promise<{ success: boolean; embed: IEmbedVideo }> {
    return this.request(`/embeds/${id}/refresh`, { method: 'POST' });
  }

  async initiateEmbedThumbnailUpload(payload: {
    filename?: string;
    mimeType?: string;
    embedId?: string;
  }): Promise<{
    success: boolean;
    uploadUrl: string;
    storageKey: string;
    storageAccount: string;
  }> {
    return this.request('/embeds/thumbnails/upload/initiate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async attachEmbedThumbnail(
    id: string,
    payload: {
      thumbnailKey: string;
      blurhash?: string;
      storageAccount?: string;
    }
  ): Promise<{ success: boolean; embed: IEmbedVideo; thumbnailUrl: string }> {
    return this.request(`/embeds/${id}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}

export const api = new ApiClient();
