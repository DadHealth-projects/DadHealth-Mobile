const { withProjectBuildGradle } = require('@expo/config-plugins');

const rules = `
// Dad Health: Google-hosted OneSignal dependencies
allprojects {
    repositories {
        exclusiveContent {
            forRepository {
                maven {
                    name = "DadHealthGoogleMaven"
                    url = uri("https://dl.google.com/dl/android/maven2/")
                }
            }
            filter {
                includeModule "com.google.firebase", "firebase-messaging"
                includeModule "androidx.work", "work-runtime"
                includeModule "androidx.browser", "browser"
            }
        }
    }
}
`;

module.exports = config => withProjectBuildGradle(config, mod => {
  const gradle = mod.modResults;
  if (gradle.language !== 'groovy') throw Error('Expected Groovy build.gradle');
  if (!gradle.contents.includes('DadHealthGoogleMaven')) gradle.contents += rules;
  return mod;
});
