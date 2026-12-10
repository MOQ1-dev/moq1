pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "moq1-whitelabel"
include(":app")

// the protocol layer: the kotlin SDK generated from the specs. this relative path is the same from
// apps/<name>/ (the app generator copies this folder next to its siblings), so keep it as it is.
includeBuild("../../sdk/kotlin")
