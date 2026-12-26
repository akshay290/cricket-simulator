const key = 'creasecraft-career-v1';
const backupKey = `${key}:before-indexeddb`;
const databaseName = 'creasecraft';
const collection = 'careerSaves';

interface StoredCareer {
  value: string;
  legacyValue: string | null;
}

export interface CareerStore {
  load(): string | null;
  save(value: string): boolean;
}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function openCareerDatabase(): Promise<IDBDatabase> {
  const operation = indexedDB.open(databaseName, 1);
  operation.onupgradeneeded = () => operation.result.createObjectStore(collection);
  return request(operation);
}

function putCareer(database: IDBDatabase, career: StoredCareer, preserveOriginal = false): Promise<void> {
  const transaction = database.transaction(collection, 'readwrite');
  const records = transaction.objectStore(collection);
  if (preserveOriginal) {
    const existing = records.get(backupKey);
    existing.onsuccess = () => {
      if (!existing.result) records.add(career, backupKey);
    };
  } else {
    records.put(career, key);
  }
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Career write aborted.'));
  });
}

function legacyCareer(): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function mirrorCareer(value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function isCareer(value: string): boolean {
  try {
    const saved = JSON.parse(value);
    return !!saved?.plans && Array.isArray(saved.career?.teams) && Array.isArray(saved.career?.fixtures);
  } catch {
    return false;
  }
}

export async function openCareerStore(): Promise<CareerStore> {
  let current = legacyCareer();
  let database: IDBDatabase | undefined;
  try {
    database = await openCareerDatabase();
    database.onversionchange = () => {
      database?.close();
      database = undefined;
    };
    const saved = await request<StoredCareer | undefined>(
      database.transaction(collection, 'readonly').objectStore(collection).get(key),
    );
    const legacyChanged = current !== null && current !== saved?.legacyValue && isCareer(current);
    const migrationSource = current !== null && isCareer(current) ? current : saved?.value;
    if (migrationSource) await putCareer(database, { value: migrationSource, legacyValue: current }, true);
    if (legacyChanged) {
      await putCareer(database, { value: current!, legacyValue: current });
    } else if (saved) {
      current = saved.value;
    }
  } catch {
    database?.close();
    database = undefined;
  }

  let pending: Promise<void> = Promise.resolve();
  return {
    load: () => current,
    save(value) {
      current = value;
      const mirrored = mirrorCareer(value);
      const legacyValue = mirrored ? value : legacyCareer();
      if (database) {
        pending = pending.then(async () => {
          if (database) await putCareer(database, { value, legacyValue });
        }).catch(() => {
          if (!mirrored) {
            window.dispatchEvent(new Event('creasecraft:save-error'));
          }
        });
      }
      return mirrored || database !== undefined;
    },
  };
}
