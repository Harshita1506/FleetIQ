# ==============================================================================
# FleetIQ — Google Cloud Infrastructure Reference (Terraform)
# Provisions: Artifact Registry, Secret Manager, Cloud Run v2 (Backend & Frontend)
# Optional: Uncomment Cloud SQL for PostgreSQL 16 + PostGIS for enterprise native DB
# ==============================================================================

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project_id" {
  type        = string
  description = "Google Cloud Project ID"
}

variable "region" {
  type        = string
  default     = "asia-south1"
  description = "GCP region (Mumbai)"
}

variable "backend_image" {
  type = string
}

variable "frontend_image" {
  type = string
}

variable "database_url_secret_id" {
  type    = string
  default = "fleetiq-database-url"
}

provider "google" {
  project = var.project_id
  region  = var.region
}

resource "google_artifact_registry_repository" "fleetiq" {
  location      = var.region
  repository_id = "fleetiq"
  format        = "DOCKER"
  description   = "FleetIQ container registry"
}

resource "google_cloud_run_v2_service" "backend" {
  name     = "fleetiq-backend"
  location = var.region

  template {
    scaling {
      min_instance_count = 0
      max_instance_count = 3
    }
    containers {
      image = var.backend_image
      ports {
        container_port = 8000
      }
      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = var.database_url_secret_id
            version = "latest"
          }
        }
      }
    }
  }
}

resource "google_cloud_run_v2_service" "frontend" {
  name     = "fleetiq-frontend"
  location = var.region

  template {
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = var.frontend_image
      ports {
        container_port = 3000
      }
      env {
        name  = "NEXT_PUBLIC_API_BASE_URL"
        value = google_cloud_run_v2_service.backend.uri
      }
    }
  }
}

output "backend_url" {
  value = google_cloud_run_v2_service.backend.uri
}

output "frontend_url" {
  value = google_cloud_run_v2_service.frontend.uri
}
