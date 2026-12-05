export interface Business {
  id: string;
  name: string;
  logo_url: string;
  created_at: string;
}

export interface Branch {
  id: string;
  business_id: string;
  name: string;
  slug: string;
  address: string;
  lat: number | '';
  lng: number | '';
  geofence_radius_m: number;
  logo_url: string;
  photo_url: string;
  created_at: string;
}

export interface Campaign {
  id: string;
  branch_id: string;
  title: string;
  description: string;
  price: number;
  image_url: string;
  starts_at: string;
  ends_at: string;
  schedule_json: string;
  active: boolean;
  published_at: string;
  created_at: string;
}

export interface Customer {
  id: string;
  device_id: string;
  branch_id: string;
  name?: string;
  created_at: string;
  marketing_opt_in?: boolean;
  has_subscription?: boolean;
}

export interface GeofenceResult {
  inside: boolean;
  notified: boolean;
  reason: string;
  distance_m: number | null;
  radius_m?: number;
  accuracy_m?: number;
  campaign?: Campaign;
  notification?: {
    title: string;
    body: string;
    url: string;
    campaign: Campaign;
  };
}

export interface PublishResult {
  campaign: Campaign;
  subscriberCount: number;
  notifications: Array<{
    customer_id: string;
    device_id: string;
    title: string;
    body: string;
    url: string;
    campaign: Campaign;
  }>;
  message: string;
}
