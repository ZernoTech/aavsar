package com.zernotech.aavsar.auth;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.ReportAsSingleViolation;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.lang.annotation.*;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.METHOD, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = {})
@ReportAsSingleViolation
@NotNull
@Size(min=8, max=16)
@Pattern(regexp="(?=.*\\p{Lu})(?=.*[0-9])(?=.*[\\p{P}\\p{S}]).+")
@interface OwnerPassword {
    String message() default "Use 8–16 characters with an uppercase letter, a number and a special character.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
