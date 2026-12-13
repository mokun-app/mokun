/*
- struct, union, enum, class declarations
- namespace declarations
- function and method definitions/declarations
- field declarations
- typedef declarations
*/
export default `
;; Namespaces
(namespace_definition
  name: [(namespace_identifier) (nested_namespace_specifier)] @name.definition.module) @definition.module

;; Classes
(class_specifier
  name: [(type_identifier) (qualified_identifier)] @name.definition.class) @definition.class

;; Structs (Classes)
(struct_specifier
  name: [(type_identifier) (qualified_identifier)] @name.definition.class) @definition.class

;; Enums (Classes)
(enum_specifier
  name: [(type_identifier) (qualified_identifier)] @name.definition.class) @definition.class

;; Unions (Classes)
(union_specifier
  name: [(type_identifier) (qualified_identifier)] @name.definition.class) @definition.class

;; In-class / in-struct method declarations (prototype or inline body)
(field_declaration_list
  [
    (field_declaration
      declarator: (function_declarator
        declarator: (field_identifier) @name.definition.method)) @definition.method
    (function_definition
      declarator: (function_declarator
        declarator: (field_identifier) @name.definition.method)) @definition.method
  ])

;; Functions and Methods
(function_definition
  declarator: [
    (function_declarator
      declarator: [
        (identifier) @name.definition.function
        (field_identifier) @name.definition.method
        (qualified_identifier) @name.definition.method
        (destructor_name) @name.definition.method
        (operator_name) @name.definition.method
      ]
    )
    (pointer_declarator
      declarator: (function_declarator
        declarator: [
          (identifier) @name.definition.function
          (field_identifier) @name.definition.method
          (qualified_identifier) @name.definition.method
          (destructor_name) @name.definition.method
          (operator_name) @name.definition.method
        ]
      )
    )
    (reference_declarator
      (function_declarator
        declarator: [
          (identifier) @name.definition.function
          (field_identifier) @name.definition.method
          (qualified_identifier) @name.definition.method
          (destructor_name) @name.definition.method
          (operator_name) @name.definition.method
        ]
      )
    )
  ]
) @definition.symbol

;; Map @definition.symbol to specific kinds
((function_definition declarator: [
  (function_declarator declarator: (identifier))
  (pointer_declarator declarator: (function_declarator declarator: (identifier)))
  (reference_declarator (function_declarator declarator: (identifier)))
]) @definition.function)

((function_definition declarator: [
  (function_declarator declarator: [(field_identifier) (qualified_identifier) (destructor_name) (operator_name)])
  (pointer_declarator declarator: (function_declarator declarator: [(field_identifier) (qualified_identifier) (destructor_name) (operator_name)]))
  (reference_declarator (function_declarator declarator: [(field_identifier) (qualified_identifier) (destructor_name) (operator_name)]))
]) @definition.method)

;; Function Prototypes
(declaration
  (function_declarator
    declarator: [
      (identifier) @name.definition.function
      (field_identifier) @name.definition.method
      (qualified_identifier) @name.definition.method
    ]
  )
) @definition.symbol

;; Map prototypes to specific kinds
((declaration (function_declarator declarator: (identifier))) @definition.function)
((declaration (function_declarator declarator: (field_identifier))) @definition.method)
((declaration (function_declarator declarator: (qualified_identifier))) @definition.method)

;; Lambdas in field initializers (dispatch tables)
(initializer_pair
  designator: (field_designator (field_identifier) @name.definition.method)
  value: (lambda_expression)) @definition.method

;; Lambdas assigned to variables
(declaration
  declarator: (init_declarator
    declarator: (identifier) @name.definition.function
    value: (lambda_expression))) @definition.function

;; Typedefs
(type_definition
  declarator: [
    (type_identifier) @name.definition.type
    (identifier) @name.definition.type
  ]
) @definition.type

;; References
(identifier) @name.reference
(field_identifier) @name.reference
(type_identifier) @name.reference
(namespace_identifier) @name.reference
`;
