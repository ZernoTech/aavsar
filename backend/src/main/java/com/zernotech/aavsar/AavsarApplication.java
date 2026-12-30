package com.zernotech.aavsar;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class AavsarApplication {

	public static void main(String[] args) {
		var application = new SpringApplication(AavsarApplication.class);
		application.addInitializers(context -> DeploymentGuard.validate(context.getEnvironment()));
		application.run(args);
		System.out.println("Aavsar Application Started Successfully");
	}

}
