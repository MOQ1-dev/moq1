pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        mavenCentral()
    }
}

// the project name is the artifact name: an android app that includes this folder with
// includeBuild("../../sdk/kotlin") depends on the coordinates dev.moq1:sdk
rootProject.name = "sdk"
