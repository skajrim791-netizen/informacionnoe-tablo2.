import { useCallback, useEffect, useState } from 'react';

export interface TarazWeatherData {
  temperatureC: number;
  humidityPct: number;
  windSpeedMs: number;
  weatherCode: number;
  isDay: boolean;
  fetchedAt: number;
}

const TARAZ_LATITUDE = 42.9;
const TARAZ_LONGITUDE = 71.3667;
const REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const REQUEST_TIMEOUT_MS = 8000;
const WEATHER_CACHE_KEY = 'taraz_weather_cache_v1';
const CACHE_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour fallback

const OPEN_METEO_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${TARAZ_LATITUDE}&longitude=${TARAZ_LONGITUDE}` +
  '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
  '&wind_speed_unit=ms&timezone=Asia%2FAlmaty';

function readCachedWeather(): TarazWeatherData | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TarazWeatherData>;
    if (
      typeof parsed.temperatureC !== 'number' ||
      typeof parsed.humidityPct !== 'number' ||
      typeof parsed.windSpeedMs !== 'number' ||
      typeof parsed.weatherCode !== 'number' ||
      typeof parsed.fetchedAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt > CACHE_MAX_AGE_MS) {
      return null;
    }
    return {
      temperatureC: parsed.temperatureC,
      humidityPct: parsed.humidityPct,
      windSpeedMs: parsed.windSpeedMs,
      weatherCode: parsed.weatherCode,
      isDay: parsed.isDay !== false,
      fetchedAt: parsed.fetchedAt,
    };
  } catch {
    return null;
  }
}

function writeCachedWeather(data: TarazWeatherData): void {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage access or quota errors
  }
}

export function useTarazWeather() {
  const [weather, setWeather] = useState<TarazWeatherData | null>(readCachedWeather);
  const [isLoading, setIsLoading] = useState<boolean>(() => readCachedWeather() === null);

  const fetchWeather = useCallback(async () => {
    let controller: AbortController | null = null;
    let timeoutId: number | null = null;

    try {
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        timeoutId = window.setTimeout(() => {
          controller?.abort();
        }, REQUEST_TIMEOUT_MS);
      }

      const response = await fetch(OPEN_METEO_URL, {
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (!response.ok) {
        return;
      }

      const payload = (await response.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          wind_speed_10m?: number;
          weather_code?: number;
          is_day?: number;
        };
      };

      const current = payload?.current;
      if (
        !current ||
        typeof current.temperature_2m !== 'number' ||
        !Number.isFinite(current.temperature_2m) ||
        typeof current.relative_humidity_2m !== 'number' ||
        !Number.isFinite(current.relative_humidity_2m) ||
        typeof current.wind_speed_10m !== 'number' ||
        !Number.isFinite(current.wind_speed_10m) ||
        typeof current.weather_code !== 'number' ||
        !Number.isFinite(current.weather_code)
      ) {
        return;
      }

      const nextData: TarazWeatherData = {
        temperatureC: current.temperature_2m,
        humidityPct: Math.max(0, Math.min(100, Math.round(current.relative_humidity_2m))),
        windSpeedMs: Math.max(0, current.wind_speed_10m),
        weatherCode: current.weather_code,
        isDay: current.is_day !== 0,
        fetchedAt: Date.now(),
      };

      setWeather(nextData);
      writeCachedWeather(nextData);
    } catch {
      // Keep the board and any cached reading intact if weather API is unreachable
    } finally {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWeather();

    const intervalId = window.setInterval(() => {
      void fetchWeather();
    }, REFRESH_INTERVAL_MS);

    const handleOnline = () => {
      void fetchWeather();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
    };
  }, [fetchWeather]);

  return { weather, isLoading };
}
