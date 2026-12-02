import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Moon,
  Sun,
  Wind,
} from 'lucide-react';
import { TarazWeatherData } from '../hooks/useTarazWeather';

interface TarazWeatherWidgetProps {
  weather: TarazWeatherData | null;
  isLoading: boolean;
  compact?: boolean;
}

interface WeatherVisualMeta {
  label: string;
  icon: typeof Sun;
  iconClass: string;
  badgeBgClass: string;
}

function getWeatherMeta(code: number, isDay: boolean): WeatherVisualMeta {
  if (code === 0) {
    return isDay
      ? {
          label: 'Ясно',
          icon: Sun,
          iconClass: 'text-[#F6C851]',
          badgeBgClass: 'bg-[#C8A24A]/15 border border-[#C8A24A]/35',
        }
      : {
          label: 'Ясно',
          icon: Moon,
          iconClass: 'text-[#CBD5E1]',
          badgeBgClass: 'bg-[#252B36] border border-[#343C4A]',
        };
  }

  if (code === 1 || code === 2) {
    return isDay
      ? {
          label: code === 1 ? 'Малооблачно' : 'Переменная облачность',
          icon: CloudSun,
          iconClass: 'text-[#F0C15A]',
          badgeBgClass: 'bg-[#C8A24A]/12 border border-[#C8A24A]/30',
        }
      : {
          label: code === 1 ? 'Малооблачно' : 'Переменная облачность',
          icon: CloudMoon,
          iconClass: 'text-[#CBD5E1]',
          badgeBgClass: 'bg-[#222833] border border-[#323A48]',
        };
  }

  if (code === 3) {
    return {
      label: 'Пасмурно',
      icon: Cloud,
      iconClass: 'text-[#B8C4D4]',
      badgeBgClass: 'bg-[#20252F] border border-[#313846]',
    };
  }

  if (code === 45 || code === 48) {
    return {
      label: 'Туман',
      icon: CloudFog,
      iconClass: 'text-[#A8B4C4]',
      badgeBgClass: 'bg-[#20252F] border border-[#313846]',
    };
  }

  if (code >= 51 && code <= 57) {
    return {
      label: 'Морось',
      icon: CloudDrizzle,
      iconClass: 'text-[#7DD3FC]',
      badgeBgClass: 'bg-[#1B2632] border border-[#38BDF8]/30',
    };
  }

  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      label: code >= 80 ? 'Ливень' : 'Дождь',
      icon: CloudRain,
      iconClass: 'text-[#60A5FA]',
      badgeBgClass: 'bg-[#1B2534] border border-[#60A5FA]/35',
    };
  }

  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {
      label: 'Снег',
      icon: CloudSnow,
      iconClass: 'text-[#E0F2FE]',
      badgeBgClass: 'bg-[#1D2633] border border-[#BAE6FD]/35',
    };
  }

  if (code >= 95 && code <= 99) {
    return {
      label: 'Гроза',
      icon: CloudLightning,
      iconClass: 'text-[#FBBF24]',
      badgeBgClass: 'bg-[#2A2218] border border-[#F59E0B]/40',
    };
  }

  return {
    label: 'Облачно',
    icon: Cloud,
    iconClass: 'text-[#B8C4D4]',
    badgeBgClass: 'bg-[#20252F] border border-[#313846]',
  };
}

function formatTemperature(tempC: number): string {
  const rounded = Math.round(tempC);
  if (rounded > 0) return `+${rounded}°`;
  return `${rounded}°`;
}

export function TarazWeatherWidget({
  weather,
  isLoading,
  compact = false,
}: TarazWeatherWidgetProps) {
  if (!weather) {
    return (
      <div
        className={`inline-flex items-center gap-2.5 rounded-xl bg-[#181C24] border border-[#2A303B] ${
          compact ? 'px-3 py-1.5' : 'px-3.5 py-1.5 lg:px-4 lg:py-2'
        }`}
      >
        <div className="w-8 h-8 lg:w-9 lg:h-9 rounded-lg bg-[#20252F] border border-[#313846] flex items-center justify-center shrink-0">
          <Cloud className="w-4 h-4 text-[#95A0AE]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-[13px] font-semibold text-[#F4F6F9] leading-tight">
            Тараз, Казахстан
          </p>
          <p className="text-[11px] sm:text-xs text-[#8D97A5] mt-0.5 leading-tight">
            {isLoading ? 'Обновление погоды...' : 'Данные о погоде временно недоступны'}
          </p>
        </div>
      </div>
    );
  }

  const meta = getWeatherMeta(weather.weatherCode, weather.isDay);
  const WeatherIcon = meta.icon;

  return (
    <div
      className={`inline-flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 rounded-xl bg-[#181C24] border border-[#2B313C] ${
        compact ? 'px-3 py-1.5' : 'px-3.5 py-1.5 lg:px-4 lg:py-2'
      } max-w-full`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-8 h-8 lg:w-9 lg:h-9 rounded-lg flex items-center justify-center shrink-0 ${meta.badgeBgClass}`}
        >
          <WeatherIcon
            className={`w-4 h-4 lg:w-[18px] lg:h-[18px] ${meta.iconClass}`}
            aria-hidden="true"
          />
        </div>

        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-xl sm:text-2xl lg:text-[1.5rem] font-bold text-[#F7F9FB] leading-none">
              {formatTemperature(weather.temperatureC)}
            </span>
            <span className="text-xs sm:text-[13px] font-semibold text-[#C8A24A] tracking-wide truncate leading-tight">
              Тараз, Казахстан
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-[#D6DCE5] font-medium mt-0.5 leading-tight truncate">
            {meta.label}
          </p>
        </div>
      </div>

      <div className="hidden sm:block w-px h-6 bg-[#2A303B] shrink-0" aria-hidden="true" />

      <div className="flex items-center gap-2.5 sm:gap-3 text-[11px] sm:text-xs text-[#BCC5D1] shrink-0">
        <div className="inline-flex items-center gap-1" title="Скорость ветра">
          <Wind className="w-3.5 h-3.5 text-[#95A0AE] shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums font-medium text-[#E5EAF0]">
            {weather.windSpeedMs.toFixed(1)} м/с
          </span>
        </div>
        <div className="inline-flex items-center gap-1" title="Влажность воздуха">
          <Droplets className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums font-medium text-[#E5EAF0]">
            {weather.humidityPct}%
          </span>
        </div>
      </div>
    </div>
  );
}
