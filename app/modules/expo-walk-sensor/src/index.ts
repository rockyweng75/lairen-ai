import { requireOptionalNativeModule } from 'expo-modules-core';

export type HealthStatus = 'available' | 'update' | 'unavailable';
export interface StepCounterReading { count: number; bootAt: number }
export interface HealthWalk { steps: number | null; meters: number | null; lastStepAt: number | null }

interface Native {
  hasStepCounter(): boolean;
  readStepCounter(): Promise<StepCounterReading | null>;
  healthStatus(): HealthStatus;
  healthGranted(): Promise<boolean>;
  requestHealth(): Promise<boolean>;
  healthRead(start: number, end: number): Promise<HealthWalk | null>;
}

/** issue 284：沒有原生模組（網頁、iPhone、Expo Go、舊版 APK）時為 null */
export const walkSensorNative = requireOptionalNativeModule<Native>('ExpoWalkSensor');
