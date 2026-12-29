@echo off
setlocal
set "BASE_DIR=%~dp0"
set "WRAPPER_JAR=%BASE_DIR%.mvn\wrapper\maven-wrapper.jar"
if not exist "%WRAPPER_JAR%" (
  echo Downloading Maven Wrapper JAR...
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; New-Item -ItemType Directory -Force -Path '%BASE_DIR%.mvn\wrapper' | Out-Null; Invoke-WebRequest -UseBasicParsing -Uri 'https://repo.maven.apache.org/maven2/org/apache/maven/wrapper/maven-wrapper/3.3.2/maven-wrapper-3.3.2.jar' -OutFile '%WRAPPER_JAR%'"
)
if not defined JAVA_HOME (
  for /f "delims=" %%i in ('where java 2^>nul') do (
    for %%j in ("%%~dpi..") do set "JAVA_HOME=%%~fj"
    goto :found_java
  )
)
:found_java
"%JAVA_HOME%\bin\java.exe" -Dmaven.multiModuleProjectDirectory="%BASE_DIR:~0,-1%" -cp "%WRAPPER_JAR%" org.apache.maven.wrapper.MavenWrapperMain %*
endlocal
