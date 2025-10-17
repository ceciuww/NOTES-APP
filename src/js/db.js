// src/js/db.js
import { openDB } from 'idb';

const DB_NAME = 'StoryAppDB';
const DB_VERSION = 2;
const STORE_NAME = 'stories';
const OFFLINE_STORE = 'offline_stories';
const FAVORITES_STORE = 'favorites';

class StoryDB {
  constructor() {
    this.db = null;
    this.userId = 'anonymous'; // Default user ID
    this.init();
  }

  // Set user ID untuk operasi yang membutuhkan
  setUser(user) {
    this.userId = user?.id || 'anonymous';
  }

  // Initialize database dengan idb
  async init() {
    try {
      this.db = await openDB(DB_NAME, DB_VERSION, {
        upgrade(db, oldVersion, newVersion, transaction) {
          console.log(`Upgrading database from version ${oldVersion} to ${newVersion}`);

          // Create stories store
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            store.createIndex('createdAt', 'createdAt', { unique: false });
            store.createIndex('name', 'name', { unique: false });
            store.createIndex('userId', 'userId', { unique: false });
          }

          // Create offline stories store for sync
          if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
            const offlineStore = db.createObjectStore(OFFLINE_STORE, { 
              keyPath: 'localId',
              autoIncrement: true 
            });
            offlineStore.createIndex('synced', 'synced', { unique: false });
            offlineStore.createIndex('createdAt', 'createdAt', { unique: false });
            offlineStore.createIndex('userId', 'userId', { unique: false });
          }

          // Create favorites store
          if (!db.objectStoreNames.contains(FAVORITES_STORE)) {
            const favoritesStore = db.createObjectStore(FAVORITES_STORE, { 
              keyPath: 'id'
            });
            favoritesStore.createIndex('storyId', 'storyId', { unique: true });
            favoritesStore.createIndex('userId', 'userId', { unique: false });
            favoritesStore.createIndex('createdAt', 'createdAt', { unique: false });
          }
        },
        
        blocked() {
          console.warn('Database connection blocked');
        },
        
        blocking() {
          console.warn('Database connection blocking');
          this.db?.close();
        },
        
        terminated() {
          console.error('Database connection terminated unexpectedly');
        }
      });
      
      console.log('Database initialized successfully');
      return this.db;
    } catch (error) {
      console.error('Failed to initialize database:', error);
      throw error;
    }
  }

  // ========== CRUD OPERATIONS FOR STORIES ==========

  // CREATE - Add single story
  async addStory(story) {
    const db = await this.ensureDB();
    return db.add(STORE_NAME, story);
  }

  // CREATE - Add multiple stories (batch operation)
  async addStories(stories) {
    const db = await this.ensureDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const promises = stories.map(story => tx.store.add(story));
    await Promise.all(promises);
    return tx.done;
  }

  // READ - Get single story by ID
  async getStory(id) {
    const db = await this.ensureDB();
    return db.get(STORE_NAME, id);
  }

  // READ - Get all stories
  async getAllStories() {
    const db = await this.ensureDB();
    return db.getAll(STORE_NAME);
  }

  // READ - Get stories by user ID
  async getUserStories(userId) {
    const db = await this.ensureDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.store.index('userId');
    return index.getAll(userId);
  }

  // READ - Search stories by query
  async searchStories(query) {
    const db = await this.ensureDB();
    const allStories = await db.getAll(STORE_NAME);
    
    return allStories.filter(story => 
      story.name?.toLowerCase().includes(query.toLowerCase()) ||
      story.description?.toLowerCase().includes(query.toLowerCase())
    );
  }

  // UPDATE - Update story
  async updateStory(story) {
    const db = await this.ensureDB();
    return db.put(STORE_NAME, story);
  }

  // DELETE - Delete story by ID
  async deleteStory(id) {
    const db = await this.ensureDB();
    return db.delete(STORE_NAME, id);
  }

  // DELETE - Clear all stories
  async clearAllStories() {
    const db = await this.ensureDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    await tx.store.clear();
    return tx.done;
  }

  // ========== FAVORITES OPERATIONS ==========

  // CREATE - Add story to favorites
  async addFavorite(storyId, storyData = null) {
    const db = await this.ensureDB();
    const favorite = {
      id: `${storyId}_${this.userId}`,
      storyId: storyId,
      userId: this.userId,
      storyData: storyData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    
    return db.put(FAVORITES_STORE, favorite);
  }

  // READ - Check if story is favorited
  async isFavorite(storyId) {
    const db = await this.ensureDB();
    const favoriteId = `${storyId}_${this.userId}`;
    const favorite = await db.get(FAVORITES_STORE, favoriteId);
    return !!favorite;
  }

  // READ - Get all favorites for current user
  async getAllFavorites() {
    const db = await this.ensureDB();
    const allFavorites = await db.getAll(FAVORITES_STORE);
    return allFavorites.filter(fav => fav.userId === this.userId);
  }

  // READ - Get favorite story IDs only
  async getFavoriteStoryIds() {
    const favorites = await this.getAllFavorites();
    return favorites.map(fav => fav.storyId);
  }

  // READ - Get favorite stories with complete data
  async getFavoriteStories() {
    const favorites = await this.getAllFavorites();
    
    const favoriteStories = [];
    for (const fav of favorites) {
      if (fav.storyData) {
        favoriteStories.push(fav.storyData);
      } else {
        const story = await this.getStory(fav.storyId);
        if (story) {
          favoriteStories.push(story);
        }
      }
    }
    
    return favoriteStories;
  }

  // UPDATE - Update favorite story data
  async updateFavoriteStoryData(storyId, storyData) {
    const db = await this.ensureDB();
    const favoriteId = `${storyId}_${this.userId}`;
    const favorite = await db.get(FAVORITES_STORE, favoriteId);
    
    if (favorite) {
      favorite.storyData = storyData;
      favorite.updatedAt = new Date().toISOString();
      return db.put(FAVORITES_STORE, favorite);
    }
  }

  // DELETE - Remove favorite by storyId (tanpa perlu userId)
  async removeFavoriteByStoryId(storyId) {
    const db = await this.ensureDB();
    const favoriteId = `${storyId}_${this.userId}`;
    return db.delete(FAVORITES_STORE, favoriteId);
  }

  // DELETE - Remove story from favorites
  async removeFavorite(storyId) {
    const db = await this.ensureDB();
    const favoriteId = `${storyId}_${this.userId}`;
    return db.delete(FAVORITES_STORE, favoriteId);
  }

  // DELETE - Clear all favorites for current user (optimized)
  async clearUserFavorites() {
    const db = await this.ensureDB();
    const tx = db.transaction(FAVORITES_STORE, 'readwrite');
    const index = tx.store.index('userId');
    const userFavorites = await index.getAll(this.userId);
    
    const promises = userFavorites.map(fav => tx.store.delete(fav.id));
    await Promise.all(promises);
    return tx.done;
  }

  // ========== OFFLINE SYNC OPERATIONS ==========

  // CREATE - Add offline story
  async addOfflineStory(story) {
    const db = await this.ensureDB();
    return db.add(OFFLINE_STORE, {
      ...story,
      synced: false,
      createdAt: new Date().toISOString(),
      userId: story.userId || this.userId
    });
  }

  // READ - Get unsynced stories
  async getUnsyncedStories() {
    const db = await this.ensureDB();
    const tx = db.transaction(OFFLINE_STORE, 'readonly');
    const index = tx.store.index('synced');
    return index.getAll(false);
  }

  // UPDATE - Mark story as synced
  async markStoryAsSynced(localId) {
    const db = await this.ensureDB();
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    const story = await tx.store.get(localId);
    
    if (story) {
      story.synced = true;
      story.syncedAt = new Date().toISOString();
      await tx.store.put(story);
    }
    return tx.done;
  }

  // DELETE - Delete offline story
  async deleteOfflineStory(localId) {
    const db = await this.ensureDB();
    return db.delete(OFFLINE_STORE, localId);
  }

  // ========== UTILITY METHODS ==========

  // Ensure database is ready
  async ensureDB() {
    if (!this.db) {
      await this.init();
    }
    return this.db;
  }

  // Get database statistics
  async getDatabaseSize() {
    const db = await this.ensureDB();
    const tx = db.transaction([STORE_NAME, OFFLINE_STORE, FAVORITES_STORE], 'readonly');
    
    const storiesCount = await tx.objectStore(STORE_NAME).count();
    const offlineCount = await tx.objectStore(OFFLINE_STORE).count();
    const favoritesCount = await tx.objectStore(FAVORITES_STORE).count();
    
    return {
      stories: storiesCount,
      offlineStories: offlineCount,
      favorites: favoritesCount,
      total: storiesCount + offlineCount + favoritesCount
    };
  }

  // Export database for backup
  async exportData() {
    const db = await this.ensureDB();
    const stories = await this.getAllStories();
    const favorites = await this.getAllFavorites();
    const offlineStories = await this.getUnsyncedStories();
    
    return {
      stories,
      favorites,
      offlineStories,
      exportDate: new Date().toISOString(),
      version: DB_VERSION
    };
  }

  // Import data from backup
  async importData(data) {
    if (data.stories && data.stories.length > 0) {
      await this.addStories(data.stories);
    }
    
    if (data.favorites && data.favorites.length > 0) {
      for (const fav of data.favorites) {
        await this.addFavorite(fav.storyId, fav.storyData);
      }
    }
  }
}

// Export class
export { StoryDB };
