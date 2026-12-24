Pod::Spec.new do |s|
  s.name           = 'RideRecorder'
  s.version        = '0.1.0'
  s.summary        = 'Records GPS, air pressure and motion to a local file.'
  s.description    = s.summary
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'Snowmate'
  s.homepage       = 'https://github.com/lmy666888/snow-mate'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreLocation', 'CoreMotion', 'UserNotifications', 'UIKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
